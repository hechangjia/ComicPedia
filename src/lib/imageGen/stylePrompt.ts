import type { ComicStyle } from "../types";
import { getStyleModifier, getStyleNegativePrompt } from "../config/styles";
import { stripStyleModifiers } from "../config/stylePairing";
import { detectStyleConflicts, stripEmbeddedStyleGuidance } from "../config/styleStrategy";

export function buildImageStylePrompt(prompt: string, style: ComicStyle): string {
  const scene = detectStyleConflicts(style, stripStyleModifiers(stripEmbeddedStyleGuidance(prompt))).cleanedPrompt;
  return [getStyleModifier(style), scene].filter(Boolean).join(", ");
}

export function buildImageNegativePrompt(style: ComicStyle, userNegative?: string): string {
  const parts = [
    "watermark, signature, logo, speech bubble, dialogue bubble, narration box, low quality, blurry, deformed",
    style === "infographic" ? "" : "text, caption, label, subtitle, title, letters, words, writing, font",
    getStyleNegativePrompt(style),
    userNegative,
  ];
  const terms = parts.filter(Boolean).join(",").split(",").map(term => term.trim()).filter(Boolean);
  return [...new Set(terms)].join(", ");
}
