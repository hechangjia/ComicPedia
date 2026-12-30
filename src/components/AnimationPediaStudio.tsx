"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Pause, Play, RotateCcw } from "lucide-react";
import { recordCanvas, type CanvasRecordingOptions } from "@/lib/animation/record";
import { drawStarSeed, STAR_SEED_DURATION_MS, type StarSeedTheme } from "@/lib/animation/starSeed";

const FPS = 24;

export function AnimationPediaStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const playheadRef = useRef(0);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [theme, setTheme] = useState<StarSeedTheme>("midnight");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const draw = useCallback((timeMs: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (ctx) drawStarSeed(ctx, timeMs, theme);
  }, [theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = 1280;
    canvas.height = 720;
    draw(playheadRef.current);
  }, [draw]);

  useEffect(() => {
    if (!playing) return;
    const startedAt = performance.now() - playheadRef.current;
    const tick = (now: number) => {
      const next = Math.min(STAR_SEED_DURATION_MS, now - startedAt);
      playheadRef.current = next;
      setPlayhead(next);
      draw(next);
      if (next >= STAR_SEED_DURATION_MS) {
        setPlaying(false);
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); };
  }, [draw, playing]);

  const seek = (value: number) => {
    const next = Math.max(0, Math.min(STAR_SEED_DURATION_MS, value));
    playheadRef.current = next;
    setPlayhead(next);
    draw(next);
  };

  const exportWebm = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setExporting(true);
    setProgress(0);
    setMessage("");
    try {
      const recording: CanvasRecordingOptions = {
        durationMs: STAR_SEED_DURATION_MS,
        fps: FPS,
        render: (timeMs) => drawStarSeed(canvas.getContext("2d")!, timeMs, theme),
        onProgress: setProgress,
      };
      const blob = await recordCanvas(canvas, recording);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `animationpedia-star-seed-${theme}.webm`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("20 秒 WebM 已生成并开始下载。浏览器端当前导出格式为 WebM。 ");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "动画导出失败，请重试。 ");
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const isAtEnd = playhead >= STAR_SEED_DURATION_MS;
  return (
    <section className="mx-auto max-w-5xl space-y-5 rounded-2xl border bg-card p-4 shadow-sm sm:p-6" aria-label="AnimationPedia 原创动画实验室">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">AnimationPedia</p>
        <h1 className="mt-1 text-2xl font-bold">借一盏星光</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">一个完全由 Canvas 绘制的 20 秒无声短片。它展示的是逐帧角色动画，和把静态漫画分镜做成动态漫画属于两条不同的生产路径。</p>
      </header>

      <div className="overflow-hidden rounded-xl bg-black shadow-inner">
        <canvas ref={canvasRef} className="block h-auto w-full" aria-label="借一盏星光动画画布" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm text-primary-foreground" onClick={() => { if (isAtEnd) seek(0); setPlaying((value) => !value); }}>
          {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}{playing ? "暂停" : isAtEnd ? "重播" : "播放"}
        </button>
        <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm" onClick={() => { setPlaying(false); seek(0); }}><RotateCcw className="h-4 w-4" aria-hidden="true" />回到开头</button>
        <input aria-label="原创动画进度" type="range" min={0} max={STAR_SEED_DURATION_MS} step={1000 / FPS} value={playhead} onChange={(event) => seek(Number(event.target.value))} className="min-w-[190px] flex-1" />
        <span className="text-xs tabular-nums text-muted-foreground">{(playhead / 1000).toFixed(1)}s / 20.0s</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="text-sm">环境版本<select className="mt-1 min-h-10 w-full rounded-md border bg-background px-3" value={theme} onChange={(event) => setTheme(event.target.value as StarSeedTheme)}><option value="midnight">深蓝月夜</option><option value="twilight">紫蓝暮色</option><option value="dawn">微光破晓</option></select></label>
        <button type="button" disabled={exporting} onClick={() => void exportWebm()} className="inline-flex min-h-10 items-center justify-center gap-2 self-end rounded-lg border px-4 text-sm disabled:opacity-50"><Download className="h-4 w-4" aria-hidden="true" />{exporting ? `正在录制 ${progress ?? 0}%` : "导出 WebM"}</button>
      </div>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      <p className="text-xs leading-5 text-muted-foreground">当前浏览器导出依赖 Canvas captureStream 和 MediaRecorder。若浏览器不支持，会保留可播放预览并给出明确提示。无音轨，也不会假称为逐帧生图。</p>
    </section>
  );
}
