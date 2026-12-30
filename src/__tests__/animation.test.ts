import { describe, expect, it, vi } from "vitest";
import type { ComicPanel } from "@/lib/types";
import { buildTimeline, drawFrame, type AnimationOptions } from "@/lib/animation";

const panel = (imageUrl?: string): ComicPanel => ({ id: 1, scene: "场景", dialogue: "对白", imagePrompt: "prompt", status: "completed", imageUrl });

const defaults: AnimationOptions = { aspect: "16:9", seconds: 1, motion: "still", transition: "auto", captions: false };

function canvas(characterWidth = 24) {
  const ctx = {
    fillRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * characterWidth, actualBoundingBoxAscent: 32, actualBoundingBoxDescent: 12 })),
    fillText: vi.fn(),
    globalAlpha: 1,
  };
  return { ...ctx, context: ctx as unknown as CanvasRenderingContext2D };
}

function artwork(naturalWidth = 1280, naturalHeight = 720): HTMLImageElement {
  return { complete: true, naturalWidth, naturalHeight } as HTMLImageElement;
}

describe("AnimationPedia timeline", () => {
  it("uses requested canvas dimensions and converts local image paths", () => {
    const timeline = buildTimeline([panel("file://task_panel0_cur")], { aspect: "16:9", seconds: 3, motion: "cinematic", transition: "fade", captions: true });
    expect(timeline).toMatchObject({ width: 1280, height: 720, fps: 24, durationMs: 3000 });
    expect(timeline.shots[0].src).toBe("/api/images/task_panel0_cur");
  });

  it("keeps original indexes and reports unavailable frames", () => {
    const timeline = buildTimeline([panel(), panel("/api/images/panel-2.png")], { aspect: "1:1", seconds: "auto", motion: "still", transition: "cut", captions: false });
    expect(timeline.width).toBe(960);
    expect(timeline.shots[0].index).toBe(1);
    expect(timeline.skipped).toEqual([0]);
    expect(timeline.durationMs).toBe(1200);
  });

  it("clamps duration to the supported 1 to 12 second range", () => {
    const options = { aspect: "9:16" as const, motion: "still" as const, transition: "cut" as const, captions: false };
    expect(buildTimeline([panel("/a")], { ...options, seconds: 0 }).durationMs).toBe(1000);
    expect(buildTimeline([panel("/a")], { ...options, seconds: 99 }).durationMs).toBe(12000);
  });

  it("uses dialogue reading time and preserves per-panel transitions in auto mode", () => {
    const first = { ...panel("/a"), dialogue: "甲乙丙丁戊", scene: "很长的场景描述不应参与字幕时长", transition: "slide" as const };
    const second = { ...panel("/b"), duration: 3, transition: "zoom" as const };
    const timeline = buildTimeline([first, second], { aspect: "1:1", seconds: "auto", motion: "still", transition: "auto", captions: true });
    expect(timeline.shots.map(shot => shot.transition)).toEqual(["slide", "zoom"]);
    expect(timeline.shots[0].endMs).toBe(1200);
    expect(timeline.shots[1].endMs - timeline.shots[1].startMs).toBe(3000);
    const sceneOnly = buildTimeline([{ ...panel("/scene"), dialogue: "  ", scene: "东行三十里到山口" }], { ...defaults, seconds: "auto" });
    expect(sceneOnly.shots[0]).toMatchObject({ caption: "东行三十里到山口", endMs: 1600 });
  });

  it("normalizes portable image keys and preserves supported browser sources", () => {
    const valid = [
      "  /api/images/a  ",
      "file://连环画 1",
      "/output/series/arc-1.webp?version=2",
      "https://cdn.example.com/panels/%E5%B1%B1.png?version=1",
      "data:image/png;base64,AAAA",
      "blob:http://localhost:3000/6c086360-fb42-4774-9b0a-41a2682c8a72",
    ];
    expect(buildTimeline(valid.map(panel), defaults).shots.map(({ src }) => src)).toEqual([
      "/api/images/a",
      "/api/images/%E8%BF%9E%E7%8E%AF%E7%94%BB%201",
      ...valid.slice(2),
    ]);
  });

  it("skips malformed, untrusted and incomplete image references", () => {
    const invalid = [
      "javascript:alert(1)", "//remote.invalid/a", "data:image/svg+xml,<svg/>",
      "data:image/png;base64,a=b", "file:///tmp/panel.png", "file://name/a",
      "file://CON", "/api/images/a%2Fb", "/api/images/a%252Fb", "/api/images/a/b",
      "/api/images/%zz", "/api/images/%E0%A4%A", "/output/%2e%2e/panel.png",
      "https:///example.com/panel.png", "http://[invalid",
      "https://user:pass@example.com/panel.png", "blob:https://",
    ];
    const timeline = buildTimeline([...invalid.map(panel), { ...panel("/pending"), status: "pending" }], defaults);
    expect(timeline.shots).toEqual([]);
    expect(timeline.skipped).toEqual(Array.from({ length: invalid.length + 1 }, (_, index) => index));
  });

  it("uses the outgoing frame at a fade boundary and lands on the incoming frame", () => {
    const timeline = buildTimeline([panel("/a"), panel("/b")], defaults);
    const a = artwork();
    const b = artwork(600, 1000);
    const images = new Map([["/a", a], ["/b", b]]);
    const { context, drawImage } = canvas();
    for (const [time, expected] of [[Number.NaN, a], [1000, a], [1335, b], [2000, b], [Infinity, b]] as const) {
      drawImage.mockClear();
      drawFrame(context, timeline, images, time);
      expect(drawImage.mock.calls).toHaveLength(1);
      expect(drawImage.mock.calls[0][0]).toBe(expected);
    }
    drawImage.mockClear();
    drawFrame(context, timeline, new Map([["/b", b]]), 1000);
    expect(drawImage.mock.calls[0][0]).toBe(b);
  });

  it("pushes entire shots in slide mode and uses a global transition override", () => {
    const panels = [panel("/a"), { ...panel("/b"), transition: "slide" as const }];
    const images = new Map([["/a", artwork()], ["/b", artwork(600, 1000)]]);
    const { context, drawImage, translate } = canvas();
    const automatic = buildTimeline(panels, defaults);
    drawFrame(context, automatic, images, 1000 + 1000 / 6);
    expect(translate.mock.calls).toEqual([[-640, 0], [640, 0]]);
    expect(drawImage.mock.calls.map(([source]) => source)).toEqual([...images.values()]);
    translate.mockClear();
    drawImage.mockClear();
    const override = buildTimeline(panels, { ...defaults, transition: "cut" });
    drawFrame(context, override, images, 1000);
    expect(translate).not.toHaveBeenCalled();
    expect(drawImage.mock.calls.map(([source]) => source)).toEqual([images.get("/b")]);
  });

  it("uses one deterministic tile mask for each dissolve frame", () => {
    const timeline = buildTimeline([panel("/a"), panel("/b")], { ...defaults, transition: "dissolve" });
    const images = new Map([["/a", artwork()], ["/b", artwork(600, 1000)]]);
    const { context, rect, clip, drawImage } = canvas();
    drawFrame(context, timeline, images, 1000);
    expect(rect).not.toHaveBeenCalled();
    drawImage.mockClear();
    drawFrame(context, timeline, images, 1000 + 1000 / 6);
    const tileRects = [...rect.mock.calls];
    expect(tileRects).toHaveLength(40);
    expect(new Set(tileRects.map((rect) => JSON.stringify(rect))).size).toBe(40);
    expect(clip).toHaveBeenCalledTimes(1);
    expect(drawImage).toHaveBeenCalledTimes(2);
    rect.mockClear();
    drawFrame(context, timeline, images, 1000 + 1000 / 6);
    expect(rect.mock.calls).toEqual(tileRects);
  });

  it("hands the subtitle over once during a transition", () => {
    const panels = [{ ...panel("/a"), dialogue: "先前" }, { ...panel("/b"), dialogue: "接下来" }];
    const timeline = buildTimeline(panels, { ...defaults, captions: true });
    const images = new Map([["/a", artwork()], ["/b", artwork()]]);
    const { context, fillText } = canvas();
    drawFrame(context, timeline, images, 1100);
    expect(fillText.mock.calls.map(([line]) => line)).toEqual(["先前"]);
    fillText.mockClear();
    drawFrame(context, timeline, images, 1200);
    expect(fillText.mock.calls.map(([line]) => line)).toEqual(["接下来"]);
  });

  it("wraps Chinese captions at measured widths and respects explicit line breaks", () => {
    const { context, fillText, fillRect } = canvas(110);
    const dialogue = "天地玄黄宇，宙洪荒「日月」盈昃。\n山风起。";
    const timeline = buildTimeline([{ ...panel("/a"), dialogue }], { ...defaults, aspect: "9:16", transition: "cut", captions: true });
    const images = new Map([["/a", artwork()]]);
    drawFrame(context, timeline, images, 0);
    drawFrame(context, timeline, images, 999);
    const lines = fillText.mock.calls.map(([line]) => String(line));
    expect(lines).toContain("山风起。");
    expect(lines.join("")).toBe(dialogue.replace("\n", ""));
    expect(lines.every((line) => !/^[，。！？」]/.test(line) && !/「$/.test(line))).toBe(true);
    for (const [line, , y, maxWidth] of fillText.mock.calls) {
      expect(String(line).length * 110).toBeLessThanOrEqual(Number(maxWidth));
      expect(Number(y) + 12).toBeLessThanOrEqual(timeline.height - 24);
    }
    for (const [, y, , height] of fillRect.mock.calls.filter(([x]) => x !== 0)) {
      expect(Number(y) + Number(height)).toBeLessThanOrEqual(timeline.height - 24);
    }
  });

  it("renders visible first and last frames, paginates captions and caches measurement", () => {
    const { context, drawImage, fillText, measureText } = canvas(100);
    const timeline = buildTimeline([{ ...panel("/a"), dialogue: "甲乙丙丁戊己庚辛壬癸".repeat(8) }], { aspect: "16:9", seconds: 4, motion: "cinematic", transition: "fade", captions: true });
    const image = { complete: true, naturalWidth: 500, naturalHeight: 1000 } as HTMLImageElement;
    const images = new Map([["/a", image]]);
    drawFrame(context, timeline, images, 0);
    expect(drawImage).toHaveBeenCalled();
    const firstCount = fillText.mock.calls.length;
    expect(firstCount).toBeLessThanOrEqual(3);
    const measured = measureText.mock.calls.length;
    drawFrame(context, timeline, images, timeline.durationMs);
    expect(measureText.mock.calls.length).toBe(measured);
    expect(fillText.mock.calls.length - firstCount).toBeLessThanOrEqual(3);
    expect(fillText).toHaveBeenCalled();
    for (const [, x, y, width, height] of drawImage.mock.calls) {
      expect(Number(x)).toBeGreaterThanOrEqual(0);
      expect(Number(y)).toBeGreaterThanOrEqual(0);
      expect(Number(x) + Number(width)).toBeLessThanOrEqual(timeline.width);
      expect(Number(y) + Number(height)).toBeLessThanOrEqual(timeline.height);
    }
  });
});
