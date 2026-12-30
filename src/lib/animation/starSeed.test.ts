import { describe, expect, it } from "vitest";
import { STAR_SEED_DURATION_MS, drawStarSeed } from "./starSeed";

function makeContext() {
  const calls: string[] = [];
  const gradient = { addColorStop: (offset: number, color: string) => calls.push(`stop:${offset}:${color}`) };
  const context = new Proxy({ canvas: { width: 1280, height: 720 } } as Record<string, unknown>, {
    get(target, property) {
      if (property in target) return target[property as string];
      if (property === "createLinearGradient" || property === "createRadialGradient") return (...args: unknown[]) => {
        calls.push(`${String(property)}:${args.join(",")}`);
        return gradient;
      };
      return (...args: unknown[]) => calls.push(`${String(property)}:${args.join(",")}`);
    },
    set(target, property, value) {
      target[property as string] = value;
      if (typeof value !== "object") calls.push(`${String(property)}:${String(value)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, calls };
}

describe("star seed animation", () => {
  it("exposes a twenty second timeline", () => {
    expect(STAR_SEED_DURATION_MS).toBe(20_000);
  });

  it("draws deterministically at any seekable time", () => {
    const first = makeContext();
    const second = makeContext();
    drawStarSeed(first.context, 11_200);
    drawStarSeed(second.context, 19_200);
    second.calls.length = 0;
    drawStarSeed(second.context, 11_200);
    expect(first.calls).toEqual(second.calls);
    expect(first.calls.length).toBeGreaterThan(100);
  });

  it("uses a distinct palette for each theme", () => {
    const palettes = (["midnight", "dawn", "twilight"] as const).map(theme => {
      const { context, calls } = makeContext();
      drawStarSeed(context, 4_000, theme);
      return calls.filter(call => call.startsWith("stop:")).slice(0, 3).join("|");
    });
    expect(new Set(palettes).size).toBe(3);
  });

  it("accepts coat and bloom independently while preserving the default palette", () => {
    const render = (customization?: Parameters<typeof drawStarSeed>[3]) => {
      const { context, calls } = makeContext();
      drawStarSeed(context, 12_400, "midnight", customization);
      return calls;
    };
    const defaults = render();
    expect(render({ coat: "red", bloom: "gold" })).toEqual(defaults);
    expect(render({ coat: "silver" })).not.toEqual(defaults);
    expect(render({ bloom: "rose" })).not.toEqual(defaults);
    expect(render({ coat: "arctic", bloom: "ice" })).toEqual(render({ coat: "arctic", bloom: "ice" }));
  });

  it("renders both the opening and completed path frames", () => {
    const opening = makeContext();
    const ending = makeContext();
    drawStarSeed(opening.context, 0);
    drawStarSeed(ending.context, STAR_SEED_DURATION_MS);
    expect(opening.calls.some(call => call.startsWith("clearRect"))).toBe(true);
    expect(ending.calls.some(call => call.startsWith("createRadialGradient"))).toBe(true);
    expect(ending.calls.length).toBeGreaterThan(opening.calls.length);
  });
});
