import { describe, expect, it, vi, beforeEach } from "vitest";
import type { ComicPanel } from "@/lib/types";

// Mock browser APIs
const mockLocalStorage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => mockLocalStorage.get(key) ?? null,
  setItem: (key: string, value: string) => mockLocalStorage.set(key, value),
  removeItem: (key: string) => mockLocalStorage.delete(key),
});

function makePanel(overrides: Partial<ComicPanel> = {}): ComicPanel {
  return {
    id: 1,
    scene: "Test scene",
    dialogue: "Test dialogue",
    imagePrompt: "a test prompt",
    status: "completed",
    imageUrl: "file://test-img-1",
    ...overrides,
  } as ComicPanel;
}

describe("export/image layout", () => {
  it("uses source aspect ratio instead of forcing square image cells", async () => {
    const { computePngRowImageHeights } = await import("@/lib/export/image");
    expect(computePngRowImageHeights([{ width: 1672, height: 941 }, { width: 1672, height: 941 }], 2)).toEqual([288]);
  });

  it("keeps mixed aspect ratios without cropping by sizing each row to its tallest image", async () => {
    const { computePngRowImageHeights } = await import("@/lib/export/image");
    expect(computePngRowImageHeights([{ width: 16, height: 9 }, { width: 1, height: 1 }, { width: 16, height: 9 }], 2)).toEqual([512, 288]);
  });
});

describe("export/shared", () => {
  beforeEach(() => {
    mockLocalStorage.clear();
  });

  it("getValidPanels filters out pending and placeholder panels", async () => {
    const { getValidPanels } = await import("@/lib/export/shared");
    const panels: ComicPanel[] = [
      makePanel({ id: 1, status: "completed", imageUrl: "file://img1" }),
      makePanel({ id: 2, status: "pending", imageUrl: undefined }),
      makePanel({ id: 3, status: "completed", imageUrl: "data:text/plain;base64,abc" }),
      makePanel({ id: 4, status: "completed", imageUrl: "file://img4" }),
      makePanel({ id: 5, status: "failed" }),
    ];
    const valid = getValidPanels(panels);
    expect(valid).toHaveLength(2);
    expect(valid.map((p) => p.id)).toEqual([1, 4]);
  });

  it("dateSuffix returns YYYY-MM-DD format", async () => {
    const { dateSuffix } = await import("@/lib/export/shared");
    const result = dateSuffix();
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("getWatermarkText returns empty string when not set", async () => {
    const { getWatermarkText } = await import("@/lib/export/shared");
    expect(getWatermarkText()).toBe("");
  });

  it("setWatermarkText persists and retrieves text", async () => {
    const { setWatermarkText, getWatermarkText } = await import("@/lib/export/shared");
    setWatermarkText("Created by Alice");
    expect(getWatermarkText()).toBe("Created by Alice");
  });

  it("setWatermarkText removes entry when empty", async () => {
    const { setWatermarkText, getWatermarkText } = await import("@/lib/export/shared");
    setWatermarkText("test");
    setWatermarkText("");
    expect(getWatermarkText()).toBe("");
  });

  it("downloadTextFile is exported", async () => {
    const { downloadTextFile } = await import("@/lib/export/shared");
    expect(typeof downloadTextFile).toBe("function");
  });
});

describe("export/markdown", () => {
  it("generateMarkdownContent produces structured markdown", async () => {
    const { generateMarkdownContent } = await import("@/lib/export/markdown");
    const panels = [
      makePanel({ id: 1, scene: "城堡远景", dialogue: "从前有座城堡", imagePrompt: "castle wide shot" }),
      makePanel({ id: 2, scene: "骑士登场", dialogue: "勇者到来", imagePrompt: "knight entrance" }),
    ];
    const md = generateMarkdownContent(panels, "测试漫画");

    expect(md).toContain("# 测试漫画");
    expect(md).toContain("## 第 1 格");
    expect(md).toContain("## 第 2 格");
    expect(md).toContain("城堡远景");
    expect(md).toContain("从前有座城堡");
    expect(md).toContain("castle wide shot");
    expect(md).toContain("panel_01.png");
    expect(md).toContain("panel_02.png");
  });

  it("generateMarkdownContent handles empty panels", async () => {
    const { generateMarkdownContent } = await import("@/lib/export/markdown");
    const md = generateMarkdownContent([], "空漫画");
    expect(md).toContain("# 空漫画");
    expect(md).toContain("面板数量：0");
    expect(md).not.toContain("## 第");
  });
});

describe("export/seedance", () => {
  it("buildSeedanceData produces structured segments", async () => {
    const { buildSeedanceData } = await import("@/lib/export/seedance");
    const script = {
      title: "测试",
      topic: "测试主题",
      style: "flat" as const,
      panels: [
        makePanel({ id: 1, scene: "开场", dialogue: "旁白一", imagePrompt: "prompt1" }),
        makePanel({ id: 2, scene: "高潮", dialogue: "旁白二", imagePrompt: "prompt2" }),
      ],
    };
    const result = buildSeedanceData(script as import("@/lib/types").ComicScript);
    expect(result.title).toBe("测试");
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0].narration).toBe("旁白一");
    expect(result.segments[0].scene).toBe("开场");
    expect(result.segmentCount).toBe(2);
    expect(result.totalDuration).toBeGreaterThan(0);
  });
});

describe('compact mixed aspect PNG rows', () => {
  it('uses natural widths at a shared row height without cropping', async () => {
    const { computePngCompactRows } = await import('@/lib/export/image');
    const rows = computePngCompactRows([{ width: 3, height: 2 }, { width: 2, height: 3 }], 2, 512, 20);
    expect(rows).toHaveLength(1);
    expect(rows[0].layouts[0].imageHeight).toBe(rows[0].layouts[1].imageHeight);
    expect(rows[0].layouts[0].width / rows[0].layouts[0].imageHeight).toBeCloseTo(1.5, 1);
    expect(rows[0].layouts[1].width / rows[0].layouts[1].imageHeight).toBeCloseTo(2 / 3, 1);
  });

  it('keeps a final single panel bounded instead of stretching it to fill columns', async () => {
    const { computePngCompactRows } = await import('@/lib/export/image');
    const rows = computePngCompactRows([{ width: 16, height: 9 }, { width: 16, height: 9 }, { width: 2, height: 3 }], 2, 512, 20);
    expect(rows).toHaveLength(2);
    expect(rows[1].layouts[0].width).toBeLessThan(512);
    expect(rows[1].height).toBeLessThanOrEqual(760);
  });

  it('caps extreme source ratios while retaining the full image area', async () => {
    const { computePngCompactRows } = await import('@/lib/export/image');
    const rows = computePngCompactRows([{ width: 1, height: 20 }, { width: 20, height: 1 }], 2, 512, 20);
    expect(rows[0].height).toBeLessThanOrEqual(760);
    expect(rows[0].layouts.every(layout => layout.width >= 160)).toBe(true);
  });
});

it('preserves full nominal widths for equal ratio columns', async () => {
  const { computePngCompactRows } = await import('@/lib/export/image');
  const [row] = computePngCompactRows([{ width: 3, height: 2 }, { width: 3, height: 2 }], 2, 512, 20);
  expect(row.layouts[0].width).toBeCloseTo(512, 5);
  expect(row.layouts[1].width).toBeCloseTo(512, 5);
  expect(row.layouts[1].x + row.layouts[1].width).toBeCloseTo(1044, 5);
});

it('keeps three-column extreme rows within the canvas width budget', async () => {
  const { computePngCompactRows } = await import('@/lib/export/image');
  const rows = computePngCompactRows([
    { width: 1, height: 20 }, { width: 20, height: 1 }, { width: 3, height: 2 },
  ], 3, 512, 20);
  const budget = 3 * 512 + 2 * 20;
  for (const row of rows) {
    const right = row.layouts.reduce((max, layout) => Math.max(max, layout.x + layout.width), 0);
    expect(right).toBeLessThanOrEqual(budget + 0.01);
  }
});
