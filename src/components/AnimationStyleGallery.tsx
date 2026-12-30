"use client";

import { useMemo, useState } from "react";
import { STYLE_META, STYLE_ORDER } from "@/lib/config/styles";
import type { ComicPanel, ComicStyle } from "@/lib/types";
import { AnimationWorkbench } from "@/components/AnimationWorkbench";

const SAMPLE_DIALOGUES = [
  "星星落进田野，狐狸发现了微弱的光。",
  "他们冒雨护住星种，沿着山路向村庄走去。",
  "星种扎根发芽，夜色里长出一棵会发光的树。",
  "村民抬头欢呼，新的光照亮了回家的路。",
];

function samplePanels(style: ComicStyle): ComicPanel[] {
  return SAMPLE_DIALOGUES.map((dialogue, index) => ({
    id: index + 1,
    scene: `${STYLE_META[style].label}样本第${index + 1}格`,
    dialogue,
    imagePrompt: `AnimationPedia ${STYLE_META[style].label} style sample`,
    imageUrl: `/animation/styles/${style}/${index + 1}.webp`,
    status: "completed",
    duration: 2.6,
    transition: (["fade", "slide", "zoom", "dissolve"] as const)[index],
  }));
}

export function AnimationStyleGallery() {
  const [selected, setSelected] = useState<ComicStyle>("inkwash");
  const panels = useMemo(() => samplePanels(selected), [selected]);
  const meta = STYLE_META[selected];

  return (
    <section className="space-y-5" aria-labelledby="animation-style-gallery-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Style Lab</p>
          <h2 id="animation-style-gallery-title" className="mt-1 text-xl font-bold">18 种画风都能直接做成动画</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            这些样本来自同一个四格故事。点选画风后，下面的工作台会加载对应分镜，支持播放、字幕、转场、画幅和 WebM 导出。
          </p>
        </div>
        <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">当前：{meta.label}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" role="list" aria-label="18 种画风样本">
        {STYLE_ORDER.map((style) => {
          const item = STYLE_META[style];
          const active = selected === style;
          return (
            <div key={style} role="listitem">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => setSelected(style)}
                className={`group w-full overflow-hidden rounded-xl border text-left transition ${active ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-card hover:border-primary/50"}`}
              >
                <img
                  src={`/animation/styles/${style}/1.webp`}
                  alt={`${item.label}画风样本`}
                  className="aspect-square w-full bg-muted object-contain p-1"
                  loading="lazy"
                />
                <span className="block truncate px-2.5 py-2 text-xs font-medium">{item.icon} {item.label}</span>
              </button>
            </div>
          );
        })}
      </div>

      <AnimationWorkbench panels={panels} title={`借一盏星光 · ${meta.label}`} />
    </section>
  );
}
