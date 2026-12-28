"use client";

import { memo, useState } from "react";
import Image from "next/image";
import type { ComicStyle, ContentType, StylePairingMode } from "@/lib/types";
import { STYLE_META, STYLE_ORDER, STYLE_GROUP_LABELS, type StyleGroup } from "@/lib/config/styles";
import { getComplementaryStyles, getRecommendedStyles, getStyleCompatibility } from "@/lib/config/styleStrategy";
import { normalizeStyleSelection } from "@/lib/config/styleSelection";

interface StyleSelectorProps {
  value: ComicStyle;
  onChange: (style: ComicStyle) => void;
  disabled?: boolean;
  contentType?: ContentType;
  recommendFor?: string;
  companionStyle?: ComicStyle;
  onCompanionChange?: (style: ComicStyle | undefined) => void;
  pairingMode?: StylePairingMode;
  onPairingModeChange?: (mode: StylePairingMode) => void;
  panelCount?: number | null;
}

const GROUP_ORDER: StyleGroup[] = ["cartoon", "realistic", "traditional", "special"];
const MODE_LABELS = { single: "单风格", supporting: "辅助搭配", contrast: "对比搭配" } as const;
const MODES: StylePairingMode[] = ["single", "supporting", "contrast"];
const ACCENTS: Record<ComicStyle, string> = {
  flat: "几何形状与纯净色块", anime: "利落高光与明快色彩", cartoon: "富有表现力的轮廓线",
  chibi: "圆润的装饰与柔和配色", manga: "粗细墨线和网点阴影", realistic: "材质纹理与自然光影",
  watercolor: "透明色层与水彩晕染", sketch: "铅笔排线与纸张肌理", inkwash: "墨色渐变和山水留白",
  pixel: "像素装饰与有限色阶", infographic: "图示元素和清晰留白", banana: "蜡笔纹理和趣味涂鸦",
  lianhuanhua: "细密的叙事线描", gongbi: "细腻勾线和矿物色层", woodcut: "刀刻线条与强烈明暗",
  paperCut: "镂空的剪纸纹样", noir: "深重阴影和高反差光线", storybook: "温暖笔触与柔和配色",
};

export const StyleSelector = memo(function StyleSelector({
  value, onChange, disabled, contentType, recommendFor, companionStyle,
  onCompanionChange, pairingMode, onPairingModeChange, panelCount,
}: StyleSelectorProps) {
  const selectedStyle = normalizeStyleSelection({ style: value }).style ?? "flat";
  const { stylePairingMode: mode, companionStyle: companion } = normalizeStyleSelection({
    style: selectedStyle, companionStyle, stylePairingMode: pairingMode,
  });
  const recommended = getRecommendedStyles(contentType, recommendFor);
  const [group, setGroup] = useState<StyleGroup | "recommended">(
    recommended.length ? "recommended" : STYLE_META[selectedStyle].group,
  );
  const activeGroup = group === "recommended" && !recommended.length ? STYLE_META[selectedStyle].group : group;
  const styles = activeGroup === "recommended"
    ? [...new Set([...recommended, selectedStyle])]
    : STYLE_ORDER.filter(style => STYLE_META[style].group === activeGroup);
  const [expanded, setExpanded] = useState(false);
  const suggestions = getComplementaryStyles(selectedStyle, { limit: 3 });
  const options = expanded ? STYLE_ORDER.filter(style => style !== selectedStyle)
    : companion && !suggestions.includes(companion) ? [...suggestions, companion] : suggestions;
  const compatibility = companion && getStyleCompatibility(selectedStyle, companion);
  const contrastPosition = panelCount && panelCount > 0
    ? `第 ${Math.floor(panelCount / 2) + 1} 格` : "叙事中段的一格";
  const groups: (StyleGroup | "recommended")[] = recommended.length ? ["recommended", ...GROUP_ORDER] : GROUP_ORDER;

  function changeMode(next: StylePairingMode) {
    onPairingModeChange?.(next);
    if (next === "single") onCompanionChange?.(undefined);
  }

  return (
    <section className="space-y-3" aria-label="画风设置">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="text-sm font-medium">主画面风格</h3>
        <span className="text-xs text-muted-foreground">已选 {STYLE_META[selectedStyle].label}</span>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="画风分类">
        {groups.map(key => (
          <button
            type="button" key={key} disabled={disabled}
            onClick={() => setGroup(key)} aria-pressed={activeGroup === key}
            className={`min-h-11 rounded-full px-3 py-2 text-xs font-medium transition-colors ${
              activeGroup === key ? "bg-primary/10 text-primary ring-1 ring-primary/30" : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {key === "recommended" ? "✨ 推荐" : STYLE_GROUP_LABELS[key]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="group" aria-label="选择主画风">
        {styles.map(style => {
          const meta = STYLE_META[style];
          return (
            <button
              key={style} type="button" aria-pressed={selectedStyle === style} disabled={disabled}
              onClick={() => onChange(style)} title={meta.description}
              className={`min-w-0 rounded-xl border p-2 text-left transition-colors disabled:opacity-60 ${
                selectedStyle === style ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary/60"
              }`}
            >
              <Image
                src={`/style-previews/${style}.jpg`} alt="" width={384} height={256}
                className="mb-2 aspect-[3/2] w-full rounded-lg object-cover"
                sizes="(min-width: 640px) 180px, 42vw"
              />
              <span className="flex items-center justify-between gap-1 px-1">
                <span className="font-medium text-sm">{meta.label}</span>
                {selectedStyle === style && <span aria-hidden="true" className="text-primary">✓</span>}
              </span>
              <span className="block text-xs leading-5 text-muted-foreground px-1">{meta.desc}</span>
            </button>
          );
        })}
      </div>
      {onCompanionChange && (
        <div className="space-y-3 rounded-xl border p-3">
          <h4 className="text-sm font-medium">
            可选搭配风格{mode === "contrast" ? "（对比）" : mode === "supporting" ? "（辅助）" : ""}
          </h4>
          {onPairingModeChange && (
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="group" aria-label="搭配方式">
              {MODES.map(key => (
                <button
                  type="button" key={key} disabled={disabled} aria-pressed={mode === key} onClick={() => changeMode(key)}
                  className={`min-h-11 rounded-md px-1 text-xs font-medium sm:text-sm ${
                    mode === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {MODE_LABELS[key]}
                </button>
              ))}
            </div>
          )}
          {mode === "single" && onPairingModeChange ? (
            <p className="text-xs leading-5 text-muted-foreground">
              全篇统一画风。选“辅助搭配”加入另一种笔触，或选“对比搭配”让转折格换一种画风。
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2" role="group" aria-label="选择第二种画风">
                {options.map(style => (
                  <button
                    type="button" key={style} disabled={disabled} aria-pressed={companion === style}
                    onClick={() => onCompanionChange(style)}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border pr-2 pl-1 text-xs ${
                      companion === style ? "bg-primary/10 border-primary text-primary" : "hover:border-primary/50"
                    }`}
                  >
                    <Image src={`/style-previews/${style}.jpg`} alt="" width={34} height={34} className="size-8 rounded object-cover" />
                    {STYLE_META[style].label}
                    {suggestions.includes(style) && <span className="text-[10px] text-muted-foreground">推荐</span>}
                  </button>
                ))}
                <button
                  type="button" onClick={() => setExpanded(!expanded)} disabled={disabled} aria-expanded={expanded}
                  className="min-h-11 px-2 text-xs rounded-lg border border-dashed hover:border-primary/50"
                >
                  {expanded ? "收起搭配" : "更多风格"}
                </button>
                <button
                  type="button" onClick={() => changeMode("single")} disabled={disabled}
                  className="min-h-11 px-2 text-xs rounded-lg text-muted-foreground hover:bg-muted"
                >
                  不搭配
                </button>
              </div>
              <div className="text-xs leading-5 text-muted-foreground" aria-live="polite">
                {!companion && (mode === "contrast"
                  ? "请选择转折格使用的第二种画风。"
                  : "请选择辅助画风，主画风的媒介和人物比例将保留。")}
                {companion && mode === "supporting" && (compatibility?.compatible
                  ? `保留${STYLE_META[selectedStyle].label}的媒介和人物比例，借用${STYLE_META[companion].label}的${ACCENTS[companion]}。`
                  : <span className="text-destructive">搭配冲突，{compatibility?.reason}。请改用对比搭配或更换第二种风格。</span>)}
                {companion && mode === "contrast" && (panelCount === 1
                  ? `只有一格，这一格会使用${STYLE_META[companion].label}。需要主画风时请选单风格。`
                  : `${contrastPosition}使用${STYLE_META[companion].label}，其余格子保持${STYLE_META[selectedStyle].label}。`)}
              </div>
            </>
          )}
          {selectedStyle === "flat" && <p className="text-xs text-muted-foreground">扁平插画适合百科、科学与知识图解，搭配信息图可以突出结构。</p>}
        </div>
      )}
    </section>
  );
});
