import type { ComicScript, ComicStyle, StylePairingMode } from "../types";
import { normalizeStyleSelection } from "./styleSelection";
import { STYLE_META, getStyleModifier } from './styles';
export type PairingMode = StylePairingMode;

export interface StylePairingInput {
  style: ComicStyle;
  companionStyle?: ComicStyle;
  stylePairingMode?: PairingMode;
  panelIndex?: number;
  totalPanels?: number;
}

export interface StylePairingResult {
  style: ComicStyle;
  companionStyle?: ComicStyle;
  mode: PairingMode;
  useCompanion: boolean;
  activeStyle: ComicStyle;
  accent?: string;
  guidance: string;
}

export function shouldUseContrast(panelIndex = 0, totalPanels = 1): boolean {
  if (totalPanels <= 0) return false;
  const index = Math.max(0, Math.min(panelIndex, totalPanels - 1));
  return index === Math.floor(totalPanels / 2);
}

// Supporting traits deliberately leave character proportions to the primary style.
const ACCENT: Record<ComicStyle, string> = {
  watercolor: "soft pigment blooms and translucent washes",
  sketch: "graphite crosshatching and paper grain",
  inkwash: "misty ink gradients and generous negative space",
  anime: "clean cel highlights and crisp color accents",
  chibi: "soft rounded decorative details and pastel accents",
  cartoon: "expressive ink contours and clear color accents",
  realistic: "material texture and natural light accents",
  flat: "geometric decorative shapes and clean color accents",
  manga: "bold ink contours and screentone shadows",
  pixel: "pixel-shaped decorative accents and a limited palette",
  infographic: "small diagrammatic motifs and clear whitespace",
  banana: "crayon texture and playful doodles",
  lianhuanhua: "fine narrative ink lines",
  gongbi: "delicate outlines and layered mineral colors",
  woodcut: "carved angular marks and stark contrast",
  paperCut: "cut-paper decorative motifs",
  noir: "deep shadows and high-contrast lighting",
  storybook: "warm brush texture and gentle colors",
};

export function resolveStylePairing(input: StylePairingInput): StylePairingResult {
  const { stylePairingMode: mode, companionStyle: companion } = normalizeStyleSelection(input);
  const contrast = mode === "contrast" && !!companion && shouldUseContrast(input.panelIndex, input.totalPanels);
  const supporting = mode === "supporting" && !!companion;
  const activeStyle = contrast ? companion! : input.style;
  const accent = supporting && companion ? ACCENT[companion] : undefined;
  let guidance = getStyleModifier(activeStyle);
  if (supporting) {
    guidance += `\nSupporting accent style traits: ${accent}. Preserve the primary medium, proportions, and text treatment.`;
  }
  if (contrast) {
    guidance += "\nContrast turning-point panel. Keep styles visually distinct and use only this panel's active modifier.";
  } else if (mode === "contrast") {
    guidance += "\nContrast inactive for this panel.";
  }
  return {
    style: input.style,
    companionStyle: companion,
    mode,
    useCompanion: contrast || supporting,
    activeStyle,
    accent,
    guidance,
  };
}

/** Build whole-script guidance so contrast scheduling is explicit to the script model. */
export function resolveScriptStyleGuidance(input: Pick<StylePairingInput, "style" | "companionStyle" | "stylePairingMode"> & { totalPanels?: number }): string {
  const { stylePairingMode: mode, companionStyle } = normalizeStyleSelection(input);
  const totalPanels = input.totalPanels && input.totalPanels > 0 ? Math.floor(input.totalPanels) : undefined;
  const primary = getStyleModifier(input.style);
  if (mode === "single" || !companionStyle) return "";
  const companion = STYLE_META[companionStyle].label;
  if (mode === "supporting") {
    return `${primary}\nSupporting accent style: ${companion}. Borrow only brush texture, palette cues, or small decorative details. Preserve the primary medium, character proportions, composition, and text treatment in every panel.`;
  }
  const target = totalPanels ? `panel ${Math.floor(totalPanels / 2) + 1} of ${totalPanels}` : "the middle panel (zero-based index floor(actual total panels / 2))";
  return `${primary}\nContrast pairing: use ${companion} only in ${target} as a visual turning point. All other panels stay in the primary style. Keep character identity, proportions, and scene continuity consistent.`;
}

/** Resolve the one style that should reach an image adapter for a panel. */
export function resolvePanelStyle(script: Pick<ComicScript, "style" | "companionStyle" | "stylePairingMode" | "panels">, panelIndex: number): StylePairingResult {
  const panel = script.panels[panelIndex];
  if (panel?.styleOverride) {
    const selection = normalizeStyleSelection(script);
    return {
      style: script.style,
      companionStyle: selection.companionStyle,
      mode: selection.stylePairingMode,
      useCompanion: false,
      activeStyle: panel.styleOverride,
      accent: undefined,
      guidance: getStyleModifier(panel.styleOverride),
    };
  }
  return resolveStylePairing({
    style: script.style,
    companionStyle: script.companionStyle,
    stylePairingMode: script.stylePairingMode,
    panelIndex,
    totalPanels: script.panels.length,
  });
}

/** Remove only complete, known style modifiers from legacy prompts before a style change. */
export function stripStyleModifiers(prompt: string): string {
  let cleaned = prompt;
  for (const style of Object.keys(STYLE_META ?? {}) as ComicStyle[]) {
    const modifier = getStyleModifier(style).trim();
    if (!modifier) continue;
    cleaned = cleaned.replace(new RegExp(`(?:^|,\\s*)${modifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=,|$)`, "gi"), "");
  }
  // Script generators historically added these standalone suffixes to imagePrompt.
  // Match whole comma-delimited clauses so ordinary scene descriptions stay intact.
  const shortStyleNames = [...Object.keys(STYLE_META), "ink wash", "paper cut"];
  const names = shortStyleNames.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  cleaned = cleaned.replace(new RegExp(`(?:^|,\\s*)(?:${names}) style(?=,|$)`, "gi"), "");
  return cleaned.replace(/,\s*,/g, ",").replace(/^\s*,|,\s*$/g, "").replace(/\s{2,}/g, " ").trim();
}
