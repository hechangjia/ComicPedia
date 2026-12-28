import { describe, expect, it } from "vitest";
import { formatStyleSelection, validateStyleSelection } from "@/lib/config/styleSelection";
import { validateGenerateRequest } from "@/lib/server/requestValidation";

describe("style selection boundary", () => {
  it("requires a companion only for pairing modes and clears it in single mode", () => {
    expect(validateStyleSelection({ style: "inkwash", stylePairingMode: "single", companionStyle: "watercolor" })).toContain("单风格");
    expect(validateStyleSelection({ style: "inkwash", stylePairingMode: "supporting" })).toContain("需要选择第二种");
    expect(validateStyleSelection({ style: "inkwash", stylePairingMode: "supporting", companionStyle: "watercolor" })).toBeNull();
  });

  it("directs incompatible supporting pairs to contrast", () => {
    expect(validateStyleSelection({ style: "inkwash", companionStyle: "pixel", stylePairingMode: "supporting" })).toContain("对比搭配");
    expect(validateStyleSelection({ style: "inkwash", companionStyle: "pixel", stylePairingMode: "contrast" })).toBeNull();
  });

  it("formats legacy and composed selections", () => {
    expect(formatStyleSelection({ style: "inkwash" })).toContain("单风格");
    expect(formatStyleSelection({ style: "inkwash", companionStyle: "lianhuanhua", stylePairingMode: "supporting" })).toContain("辅助搭配");
  });

  it("rejects invalid server requests while allowing legacy single style", () => {
    expect(validateGenerateRequest({ topic: "x", style: "inkwash" })).toBeNull();
    expect(validateGenerateRequest({ topic: "x", style: "unknown-style" })).toContain("风格");
    expect(validateGenerateRequest({ topic: "x", style: "inkwash", companionStyle: "watercolor", stylePairingMode: "single" })).toContain("单风格");
  });
});

it("normalizes legacy companion-only records and swaps duplicate primary safely", async () => {
  const { normalizeStyleSelection, swapPrimaryCompanion } = await import("@/lib/config/styleSelection");
  expect(normalizeStyleSelection({ style: "inkwash", companionStyle: "watercolor" })).toEqual({ style: "inkwash", companionStyle: "watercolor", stylePairingMode: "supporting" });
  expect(normalizeStyleSelection({ style: "inkwash", companionStyle: "watercolor", stylePairingMode: "single" }).companionStyle).toBeUndefined();
  expect(swapPrimaryCompanion({ style: "inkwash", companionStyle: "watercolor", stylePairingMode: "supporting" }, "watercolor")).toMatchObject({ style: "watercolor", companionStyle: "inkwash" });
});
