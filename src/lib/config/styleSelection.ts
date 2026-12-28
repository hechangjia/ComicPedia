import type { ComicStyle, StylePairingMode } from "@/lib/types";
import { STYLE_META } from "@/lib/config/styles";
import { getStyleCompatibility } from "@/lib/config/styleStrategy";

export interface StyleSelectionInput {
  style?: unknown;
  companionStyle?: unknown;
  stylePairingMode?: unknown;
}

export function isComicStyle(value: unknown): value is ComicStyle {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(STYLE_META, value);
}

export function isStylePairingMode(value: unknown): value is StylePairingMode {
  return value === "single" || value === "supporting" || value === "contrast";
}

/** Shared validation for browser preflight and server request boundaries. */
export function validateStyleSelection(input: StyleSelectionInput): string | null {
  if (!isComicStyle(input.style)) return "请选择有效的主画面风格";
  const mode = input.stylePairingMode ?? (isComicStyle(input.companionStyle) ? "supporting" : "single");
  if (!isStylePairingMode(mode)) return "风格搭配模式无效，请重新选择";

  if (mode === "single") {
    if (input.companionStyle !== undefined && input.companionStyle !== null && input.companionStyle !== "") {
      return "单风格模式不能携带辅助风格，请清除搭配后再提交";
    }
    return null;
  }

  if (!isComicStyle(input.companionStyle)) return `${mode === "contrast" ? "对比" : "辅助"}搭配需要选择第二种画面风格`;
  if (input.style === input.companionStyle) return "主风格和辅助风格不能相同";

  const compatibility = getStyleCompatibility(input.style, input.companionStyle);
  if (!compatibility.compatible && mode === "supporting") {
    return `${compatibility.reason}。请切换为对比搭配，或更换辅助风格`;
  }
  return null;
}

export function formatStyleSelection(input: { style: ComicStyle; companionStyle?: ComicStyle; stylePairingMode?: StylePairingMode }): string {
  const safeStyle = isComicStyle(input.style) ? input.style : "flat";
  const { stylePairingMode: mode, companionStyle } = normalizeStyleSelection({ ...input, style: safeStyle });
  const primary = STYLE_META[safeStyle].label;
  if (mode === "single") return `${primary} · 单风格`;
  if (!companionStyle) return `${primary} · ${mode === "contrast" ? "对比" : "辅助"}搭配（待选第二种风格）`;
  const companion = STYLE_META[companionStyle]?.label ?? companionStyle;
  return `${primary} + ${companion} · ${mode === "contrast" ? "对比搭配" : "辅助搭配"}`;
}

/** Normalize persisted legacy or malformed style selections for safe UI use. */
export function normalizeStyleSelection(input: StyleSelectionInput): { style?: ComicStyle; companionStyle?: ComicStyle; stylePairingMode: StylePairingMode } {
  const style = isComicStyle(input.style) ? input.style : undefined;
  const companionStyle = isComicStyle(input.companionStyle) && input.companionStyle !== style ? input.companionStyle : undefined;
  const explicitMode = isStylePairingMode(input.stylePairingMode) ? input.stylePairingMode : undefined;
  const stylePairingMode = explicitMode ?? (companionStyle ? "supporting" : "single");
  return { style, companionStyle: stylePairingMode === "single" ? undefined : companionStyle, stylePairingMode };
}

export function swapPrimaryCompanion(input: { style: ComicStyle; companionStyle?: ComicStyle; stylePairingMode: StylePairingMode }, nextStyle: ComicStyle) {
  if (nextStyle === input.companionStyle && input.companionStyle !== input.style) {
    return { ...input, style: nextStyle, companionStyle: input.style };
  }
  return { ...input, style: nextStyle };
}
