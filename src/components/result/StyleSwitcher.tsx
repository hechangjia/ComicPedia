"use client";

import { memo, useState } from "react";
import type { ComicStyle, StylePairingMode } from "@/lib/types";
import { STYLE_META, STYLE_ORDER } from "@/lib/config/styles";
import { StyleSelector } from "@/components/StyleSelector";
import {
  formatStyleSelection,
  normalizeStyleSelection,
  swapPrimaryCompanion,
  validateStyleSelection,
} from "@/lib/config/styleSelection";

interface StyleSwitcherProps {
  currentStyle: ComicStyle;
  companionStyle?: ComicStyle;
  pairingMode?: StylePairingMode;
  panelCount?: number;
  generatingAll: boolean;
  onChangeStyle: (style: ComicStyle, companionStyle?: ComicStyle, pairingMode?: StylePairingMode) => void;
}

interface PendingSelection {
  style: ComicStyle;
  companionStyle?: ComicStyle;
  stylePairingMode: StylePairingMode;
}

export const StyleSwitcher = memo(function StyleSwitcher({
  currentStyle, companionStyle, pairingMode, panelCount, generatingAll, onChangeStyle,
}: StyleSwitcherProps) {
  const normalized = normalizeStyleSelection({
    style: currentStyle, companionStyle, stylePairingMode: pairingMode,
  });
  const current = { ...normalized, style: normalized.style ?? "flat" as const };
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const error = pending && validateStyleSelection(pending);

  function selectPrimary(style: ComicStyle) {
    if (!generatingAll) setPending(previous => swapPrimaryCompanion(previous ?? current, style));
  }

  function confirm() {
    if (!pending || generatingAll || error) return;
    onChangeStyle(pending.style, pending.companionStyle, pending.stylePairingMode);
    setPending(null);
  }

  return (
    <div className="no-print space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-muted-foreground">画面风格：</span>
        <strong className="font-semibold">{formatStyleSelection(current)}</strong>
      </p>
      {!pending && (
        <div className="flex flex-wrap gap-1.5">
          {STYLE_ORDER.map(style => (
            <button
              type="button"
              key={style}
              onClick={() => selectPrimary(style)}
              disabled={generatingAll}
              aria-pressed={style === current.style}
              title={STYLE_META[style].description}
              className={`min-h-11 px-2.5 py-2 text-xs rounded-full border transition-all disabled:opacity-40 ${
                style === current.style
                  ? "bg-primary text-primary-foreground border-primary font-medium"
                  : "hover:bg-accent hover:border-primary/30 text-muted-foreground"
              }`}
            >
              {STYLE_META[style].label}
            </button>
          ))}
        </div>
      )}
      {pending && (
        <section
          className="rounded-lg border p-3 space-y-3"
          onKeyDown={event => { if (event.key === "Escape") setPending(null); }}
          aria-label="确认更换画面风格"
          role="dialog"
        >
          <StyleSelector
            disabled={generatingAll}
            value={pending.style}
            onChange={selectPrimary}
            companionStyle={pending.companionStyle}
            onCompanionChange={style => setPending(prev => prev && { ...prev, companionStyle: style })}
            pairingMode={pending.stylePairingMode}
            onPairingModeChange={mode => setPending(prev => prev && {
              ...prev, stylePairingMode: mode,
              companionStyle: mode === "single" ? undefined : prev.companionStyle,
            })}
            panelCount={panelCount}
          />
          <p className="text-sm font-medium" aria-live="polite">{formatStyleSelection(pending)}</p>
          {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
          <p className="text-xs leading-relaxed">
            将调用模型重绘{panelCount ? `全部 ${panelCount} 格` : "全部画面"}，可能产生费用。分镜文字、单格指定的风格与旧图片版本会保留。
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={generatingAll || Boolean(error)}
              className="min-h-11 px-4 py-2 text-sm font-medium rounded-md bg-primary text-primary-foreground disabled:opacity-50"
              onClick={confirm}
            >
              确认重生成
            </button>
            <button type="button" className="min-h-11 px-4 py-2 text-sm rounded-md border" onClick={() => setPending(null)}>
              取消
            </button>
          </div>
        </section>
      )}
      {!pending && <p className="text-xs leading-relaxed text-muted-foreground">更换风格或搭配后，确认才会重新生成全部图片。</p>}
    </div>
  );
});
