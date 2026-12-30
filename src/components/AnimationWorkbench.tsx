"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Pause, Play } from "lucide-react";
import { buildTimeline, drawFrame, type AnimationOptions } from "@/lib/animation";
import { recordCanvas } from "@/lib/animation/record";
import { triggerBlobDownload } from "@/lib/export/shared";
import type { ComicPanel } from "@/lib/types";

interface AnimationWorkbenchProps {
  panels: readonly ComicPanel[];
  title: string;
}

const DEFAULT_OPTIONS: AnimationOptions = {
  aspect: "16:9",
  seconds: "auto",
  motion: "cinematic",
  transition: "auto",
  captions: true,
};

const EMPTY_IMAGES: ReadonlyMap<string, HTMLImageElement> = new Map();
const BUTTON = "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50 disabled:hover:bg-transparent";
const SELECT = "min-h-11 w-full rounded-lg border bg-background px-2";

function loadCanvasImage(src: string, signal: AbortSignal): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";

    const finish = (loaded: HTMLImageElement | null) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      image.onload = null;
      image.onerror = null;
      if (!loaded) image.removeAttribute("src");
      resolve(loaded);
    };
    const abort = () => finish(null);
    const timeout = setTimeout(abort, 15_000);
    signal.addEventListener("abort", abort, { once: true });
    image.onload = () => finish(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = abort;
    image.src = src;
  });
}

function formatTime(timeMs: number) {
  const seconds = Math.floor(timeMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function AnimationWorkbench({ panels, title }: AnimationWorkbenchProps) {
  const headingId = useId();
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const available = useMemo(() => buildTimeline(panels, DEFAULT_OPTIONS), [panels]);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [assets, setAssets] = useState<{
    source: typeof available;
    attempt: number;
    images: ReadonlyMap<string, HTMLImageElement>;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    const sources = [...new Set(available.shots.map(({ src }) => src))];
    void Promise.all(sources.map(async (src) => {
      const image = await loadCanvasImage(src, controller.signal);
      return [src, image] as const;
    })).then((entries) => {
      if (controller.signal.aborted) return;
      const images = new Map<string, HTMLImageElement>();
      for (const [src, image] of entries) {
        if (image) images.set(src, image);
      }
      setAssets({ source: available, attempt: loadAttempt, images });
    });
    return () => controller.abort();
  }, [available, loadAttempt]);

  const assetsReady = assets?.source === available && assets.attempt === loadAttempt;
  const images = assetsReady ? assets.images : EMPTY_IMAGES;
  const unreadable = useMemo(() => assetsReady
    ? available.shots.filter(({ src }) => !images.has(src)).map(({ index }) => index)
    : [], [assetsReady, available, images]);
  const timeline = useMemo(() => {
    const disabled = new Set(unreadable);
    const sourcePanels = disabled.size
      ? panels.map((panel, index) => disabled.has(index) ? { ...panel, status: "failed" as const } : panel)
      : panels;
    return buildTimeline(sourcePanels, options);
  }, [panels, options, unreadable]);

  const canvas = useRef<HTMLCanvasElement>(null);
  const position = useRef(0);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const recording = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number>();
  const [message, setMessage] = useState("");
  const exporting = progress !== undefined;
  const ready = assetsReady && timeline.shots.length > 0;
  const currentTime = Math.min(playhead, timeline.durationMs);
  const activeShotIndex = timeline.shots.findLastIndex(({ startMs }) => startMs <= currentTime);
  const activeShot = timeline.shots[activeShotIndex];

  const draw = useCallback((timeMs: number) => {
    const context = canvas.current?.getContext("2d");
    if (context) drawFrame(context, timeline, images, timeMs);
  }, [timeline, images]);

  useEffect(() => {
    draw(position.current);
  }, [draw]);

  useEffect(() => {
    if (!playing || !ready) return;
    const start = performance.now() - position.current;
    const frameMs = 1000 / timeline.fps;
    let frameRequest = 0;
    let lastFrame = -1;
    let lastPositionUpdate = -80;
    function tick(now: number) {
      const elapsed = Math.min(timeline.durationMs, Math.max(0, now - start));
      position.current = elapsed;
      const frame = Math.floor(elapsed / frameMs);
      if (frame > lastFrame || elapsed === timeline.durationMs) {
        lastFrame = frame;
        draw(elapsed);
      }
      if (elapsed - lastPositionUpdate >= 80 || elapsed === timeline.durationMs) {
        lastPositionUpdate = elapsed;
        setPlayhead(elapsed);
      }
      if (elapsed === timeline.durationMs) setPlaying(false);
      else frameRequest = requestAnimationFrame(tick);
    }
    frameRequest = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameRequest);
  }, [playing, ready, timeline.durationMs, timeline.fps, draw]);

  useEffect(() => () => {
    const controller = recording.current;
    recording.current = null;
    controller?.abort();
  }, []);

  function seek(timeMs: number) {
    const bounded = Math.min(timeline.durationMs, Math.max(0, timeMs));
    position.current = bounded;
    setPlayhead(bounded);
    draw(bounded);
  }

  function jumpToShot(direction: -1 | 1) {
    const target = timeline.shots[activeShotIndex + direction];
    if (!target) return;
    setPlaying(false);
    seek(target.startMs);
  }

  function changeOptions(patch: Partial<AnimationOptions>) {
    setPlaying(false);
    setOptions((current) => ({ ...current, ...patch }));
    setMessage("");
    if (patch.seconds !== undefined) seek(0);
  }

  async function exportVideo() {
    if (recording.current || !ready) return;
    const controller = new AbortController();
    recording.current = controller;
    setPlaying(false);
    setProgress(0);
    setMessage("");
    try {
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = timeline.width;
      exportCanvas.height = timeline.height;
      const context = exportCanvas.getContext("2d");
      if (!context) throw new Error("无法创建视频画布。");
      const blob = await recordCanvas(exportCanvas, {
        durationMs: timeline.durationMs,
        fps: timeline.fps,
        signal: controller.signal,
        render: (timeMs) => drawFrame(context, timeline, images, timeMs),
        onProgress: setProgress,
      });
      if (controller.signal.aborted) return;
      const name = title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 120) || "动画漫画";
      triggerBlobDownload(blob, `${name}.webm`);
      setMessage("WebM 已生成并开始下载。");
    } catch (error) {
      if (recording.current !== controller) return;
      if (controller.signal.aborted) setMessage("已取消导出。");
      else setMessage(error instanceof Error ? error.message : "WebM 导出失败，请重试。");
    } finally {
      if (recording.current === controller) {
        recording.current = null;
        setProgress(undefined);
      }
    }
  }

  return (
    <section aria-labelledby={headingId} className="no-print space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={headingId} className="text-lg font-semibold">AnimationPedia</h2>
          <p className="mt-1 text-sm text-muted-foreground">用漫画分镜制作带镜头运动、转场和字幕的无声视频。</p>
        </div>
        {exporting ? (
          <button type="button" className={BUTTON} onClick={() => recording.current?.abort()}>取消导出</button>
        ) : (
          <button type="button" className={BUTTON} onClick={() => void exportVideo()} disabled={!ready}>
            <Download className="size-4" aria-hidden="true" /> 导出 WebM
          </button>
        )}
      </div>

      {available.shots.length === 0 && <p className="text-sm text-muted-foreground">生成至少一格画面后即可预览动画。</p>}

      {available.shots.length > 0 && (
        <>
          <div className="relative grid place-items-center overflow-hidden rounded-lg bg-[#0b0e13]">
            <canvas
              ref={canvas}
              width={timeline.width}
              height={timeline.height}
              role="img"
              aria-label="动画画布预览"
              className="block h-auto max-h-[64dvh] max-w-full object-contain"
            />
            {!assetsReady && <span className="absolute rounded-md bg-black/80 px-3 py-2 text-sm text-white">正在加载分镜…</span>}
            {assetsReady && !ready && <span className="absolute rounded-md bg-black/80 px-3 py-2 text-sm text-white">分镜图片无法读取</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} onClick={() => jumpToShot(-1)} disabled={!ready || activeShotIndex <= 0} aria-label="上一格">
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${BUTTON} bg-primary text-primary-foreground enabled:hover:bg-primary/90 disabled:hover:bg-primary`}
              disabled={!ready}
              onClick={() => {
                if (!playing && position.current >= timeline.durationMs) seek(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {playing ? "暂停" : currentTime === timeline.durationMs ? "重播" : "播放"}
            </button>
            <button type="button" className={BUTTON} onClick={() => jumpToShot(1)} disabled={!ready || activeShotIndex >= timeline.shots.length - 1} aria-label="下一格">
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">{formatTime(currentTime)} / {formatTime(timeline.durationMs)}</span>
            <input
              type="range"
              aria-label="动画进度"
              aria-valuetext={formatTime(currentTime)}
              min={0}
              max={timeline.durationMs}
              step={1}
              value={currentTime}
              onChange={(event) => {
                setPlaying(false);
                seek(Number(event.target.value));
              }}
              disabled={!ready}
              className="h-8 w-full accent-primary"
            />
          </div>

          {ready && activeShot && (
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">第 {activeShot.index + 1} 格</span>
              {options.captions && activeShot.caption ? ` · ${activeShot.caption}` : ""}
            </p>
          )}

          <fieldset disabled={exporting} className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-5 disabled:opacity-60">
            <legend className="sr-only">动画设置</legend>
            <label className="space-y-1">
              <span>画幅</span>
              <select className={SELECT} value={options.aspect} onChange={(event) => changeOptions({ aspect: event.target.value as AnimationOptions["aspect"] })}>
                <option value="16:9">16:9 横屏</option>
                <option value="9:16">9:16 竖屏</option>
                <option value="1:1">1:1 方形</option>
              </select>
            </label>
            <label className="space-y-1">
              <span>每格时长</span>
              <select className={SELECT} value={options.seconds} onChange={(event) => changeOptions({ seconds: event.target.value === "auto" ? "auto" : Number(event.target.value) })}>
                <option value="auto">自动</option>
                {[1, 2, 3, 5, 8, 12].map((seconds) => <option key={seconds} value={seconds}>{seconds} 秒</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span>镜头</span>
              <select className={SELECT} value={options.motion} onChange={(event) => changeOptions({ motion: event.target.value as AnimationOptions["motion"] })}>
                <option value="cinematic">动态镜头</option>
                <option value="still">静态画面</option>
              </select>
            </label>
            <label className="space-y-1">
              <span>转场</span>
              <select className={SELECT} value={options.transition} onChange={(event) => changeOptions({ transition: event.target.value as AnimationOptions["transition"] })}>
                <option value="auto">跟随分镜</option>
                <option value="fade">叠化</option>
                <option value="cut">直接切换</option>
                <option value="slide">滑动</option>
                <option value="zoom">推近</option>
                <option value="dissolve">碎片溶解</option>
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2 self-end">
              <input type="checkbox" checked={options.captions} onChange={(event) => changeOptions({ captions: event.target.checked })} className="size-4 accent-primary" />
              显示字幕
            </label>
          </fieldset>
        </>
      )}

      <div className="space-y-2 text-sm text-muted-foreground">
        {available.skipped.length > 0 && <p>已跳过缺图的分镜（第 {available.skipped.map((index) => index + 1).join("、")} 格）。</p>}
        {unreadable.length > 0 && (
          <p>
            已跳过无法读取的分镜（第 {unreadable.map((index) => index + 1).join("、")} 格）。
            <button type="button" disabled={exporting} className="min-h-11 px-2 underline underline-offset-4 disabled:opacity-50" onClick={() => {
              setPlaying(false);
              seek(0);
              setLoadAttempt((attempt) => attempt + 1);
            }}>重试加载</button>
          </p>
        )}
        {exporting && (
          <label className="flex flex-wrap items-center gap-3">
            正在录制 WebM，请保持此页在前台。
            <progress aria-label="视频导出进度" max={100} value={progress} className="accent-primary" />
          </label>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </section>
  );
}
