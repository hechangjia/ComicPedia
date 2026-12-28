"use client";

import type { ComicPanel, ComicStyle } from "@/lib/types";
import { Image as ImageIcon } from "lucide-react";
import { STYLE_META } from "@/lib/config/styles";
import { resolveStylePairing } from "@/lib/config/stylePairing";
import { normalizeStyleSelection } from "@/lib/config/styleSelection";


interface EditorPreviewProps {
  panels: ComicPanel[];
  style: ComicStyle;
  companionStyle?: ComicStyle;
  stylePairingMode?: "single" | "supporting" | "contrast";
}

export function EditorPreview({ panels, style, companionStyle, stylePairingMode }: EditorPreviewProps) {
  const normalized = normalizeStyleSelection({ style, companionStyle, stylePairingMode });
  const resolvedStyle = normalized.style ?? style;
  return (
    <div className="grid grid-cols-2 gap-3">
      {panels.map((panel, i) => {
        const pairing = panel.styleOverride ? { activeStyle: panel.styleOverride } : resolveStylePairing({ style: resolvedStyle, companionStyle: normalized.companionStyle, stylePairingMode: normalized.stylePairingMode, panelIndex: i, totalPanels: panels.length });
        return (
        <div key={panel.id ?? i} className="space-y-1">
          {/* Thumbnail */}
          <div className="aspect-square rounded-lg border bg-muted/30 overflow-hidden flex items-center justify-center">
            {panel.imageUrl && !panel.imageUrl.startsWith("data:text/plain") ? (
              <img
                src={panel.imageUrl}
                alt={`面板 ${i + 1}`}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="text-center text-muted-foreground/40 text-xs p-2">
                <ImageIcon className="w-8 h-8 mx-auto mb-1 opacity-40" strokeWidth={1.5} />
                {i + 1}
              </div>
            )}
          </div>
          {/* Scene */}
          {panel.scene && (
            <p className="text-[11px] text-foreground/80 line-clamp-2 leading-snug">{panel.scene}</p>
          )}
          {/* Dialogue */}
          {panel.dialogue && (
            <p className="text-[11px] text-muted-foreground italic line-clamp-2 leading-snug">{panel.dialogue}</p>
          )}
          {/* Style badge */}
          {(panel.styleOverride || style) && (
            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] bg-muted text-muted-foreground">
              {STYLE_META[pairing.activeStyle]?.label ?? pairing.activeStyle}
            </span>
          )}
        </div>
      ); })}
    </div>
  );
}
