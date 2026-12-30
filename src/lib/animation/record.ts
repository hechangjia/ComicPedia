export interface CanvasRecordingOptions {
  durationMs: number;
  fps: number;
  render: (timeMs: number) => void;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
  mimeType?: string;
}

const WEBM_MIME_TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
const MP4_MIME_TYPES = [
  "video/mp4;codecs=avc1.42001f",
  "video/mp4;codecs=avc1.4d401f",
  "video/mp4",
];

export type AnimationVideoFormat = "webm" | "mp4";

function supportedMimeTypes(mimeTypes: readonly string[]): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return mimeTypes.find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
}

export function getSupportedWebmMimeType(): string | undefined {
  return supportedMimeTypes(WEBM_MIME_TYPES);
}

export function getSupportedMp4MimeType(): string | undefined {
  return supportedMimeTypes(MP4_MIME_TYPES);
}

export function getSupportedVideoMimeType(format: AnimationVideoFormat): string | undefined {
  return format === "mp4" ? getSupportedMp4MimeType() : getSupportedWebmMimeType();
}

/** Records the supplied canvas while the caller controls each rendered frame. */
export async function recordCanvas(canvas: HTMLCanvasElement, options: CanvasRecordingOptions): Promise<Blob> {
  const { durationMs, fps, render, signal, onProgress } = options;
  signal?.throwIfAborted();
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error("视频时长必须大于 0。");
  if (!Number.isInteger(fps) || fps <= 0 || fps > 60) throw new Error("视频帧率必须在 1 到 60 之间。");
  if (!canvas.width || !canvas.height) throw new Error("视频画布尺寸无效。");
  if (typeof canvas.captureStream !== "function") throw new Error("当前浏览器不支持画布视频录制。");
  const mimeType = options.mimeType || getSupportedWebmMimeType();
  if (!mimeType || typeof MediaRecorder === "undefined") throw new Error("当前浏览器不支持 WebM 导出，可在 Chrome 或 Edge 中重试。");
  if (document.hidden) throw new Error("请将动画页面保持在前台，再开始导出。");

  render(0);
  let stream: MediaStream;
  try {
    stream = canvas.captureStream(fps);
  } catch (error) {
    if (error instanceof DOMException && error.name === "SecurityError") {
      throw new Error("画布上的跨域素材无法录制，请改用可以导出的素材。", { cause: error });
    }
    throw error;
  }

  try {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
    return await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      const frameMs = 1000 / fps;
      let frameRequest = 0;
      let timeout = 0;
      let lastFrame = 0;
      let lastProgress = 0;
      let startedAt = 0;
      let finishedDrawing = false;

      function cleanUp() {
        cancelAnimationFrame(frameRequest);
        window.clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
        document.removeEventListener("visibilitychange", visibilityChanged);
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
      }
      function fail(error: unknown) {
        cleanUp();
        if (recorder.state !== "inactive") recorder.stop();
        reject(error);
      }
      function abort() {
        fail(signal?.reason ?? new DOMException("视频录制已取消。", "AbortError"));
      }
      function visibilityChanged() {
        if (document.hidden && !finishedDrawing) fail(new Error("导出时页面切到了后台。请回到此页重新导出。"));
      }
      function tick(now: number) {
        try {
          const elapsed = now - startedAt;
          if (elapsed >= durationMs) {
            finishedDrawing = true;
            onProgress?.(100);
            recorder.stop();
            return;
          }
          const frame = Math.floor(elapsed / frameMs);
          if (frame > lastFrame) {
            render(frame * frameMs);
            lastFrame = frame;
          }
          const progress = Math.floor(elapsed / durationMs * 100);
          if (progress > lastProgress) {
            lastProgress = progress;
            onProgress?.(progress);
          }
          frameRequest = requestAnimationFrame(tick);
        } catch (error) {
          fail(error);
        }
      }

      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recorder.onerror = () => fail(new Error("浏览器视频编码失败，请重试或更换浏览器。"));
      recorder.onstop = () => {
        cleanUp();
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
        if (finishedDrawing && blob.size) resolve(blob);
        else reject(new Error("视频录制提前结束，请重试。"));
      };
      signal?.addEventListener("abort", abort, { once: true });
      document.addEventListener("visibilitychange", visibilityChanged);
      try {
        signal?.throwIfAborted();
        recorder.start();
        startedAt = performance.now();
        // Redraw once recording begins to capture the first shot immediately.
        render(0);
        onProgress?.(0);
        timeout = window.setTimeout(
          () => fail(new Error("视频录制超时，请重试。")),
          durationMs + 5000,
        );
        frameRequest = requestAnimationFrame(tick);
      } catch (error) {
        fail(error);
      }
    });
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}
