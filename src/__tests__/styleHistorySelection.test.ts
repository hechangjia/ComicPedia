import { describe, expect, it } from "vitest";
import { formatStyleSelection } from "@/lib/config/styleSelection";
import { resolvePanelStyle } from "@/lib/config/stylePairing";

describe("style history and panel selection", () => {
  it("formats new pairings and keeps legacy single styles readable", () => {
    expect(formatStyleSelection({ style: "flat", companionStyle: "infographic", stylePairingMode: "supporting" })).toContain("扁平插画 + 手绘信息图");
    expect(formatStyleSelection({ style: "anime" })).toContain("日系动漫 · 单风格");
  });
  it("lets a panel override win and restores inherited turning-point style", () => {
    const script: any = { style: "flat", companionStyle: "anime", stylePairingMode: "contrast", panels: [{ styleOverride: "inkwash" }, {}] };
    expect(resolvePanelStyle(script, 0).activeStyle).toBe("inkwash");
    expect(resolvePanelStyle(script, 1).activeStyle).toBe("anime");
  });
});
