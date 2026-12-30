import type { ComicPanel, PanelTransition } from "../types";

export interface AnimationOptions {
  aspect: "16:9" | "9:16" | "1:1";
  seconds: number | "auto";
  motion: "cinematic" | "still";
  transition: PanelTransition | "auto";
  captions: boolean;
}

export interface AnimationShot {
  index: number;
  src: string;
  startMs: number;
  endMs: number;
  caption: string;
  transition?: PanelTransition;
}

export interface AnimationTimeline {
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  shots: AnimationShot[];
  options: AnimationOptions;
  skipped: number[];
}

const FPS = 24;
const IMAGE_ROUTE = "/api/images/";
const CONTROL_OR_BACKSLASH = /[\u0000-\u001f\u007f\\]/;
const CLOSING = new Set(Array.from(",.!?:;，。！？；：、…)]}）］｝〉》」』】〕〗〞’”»"));
const OPENING = new Set(Array.from("([{（［｛〈《「『【〔〖〝‘“«"));
const DEFAULT_COLORS = ["#141923", "#080b12"] as const;
type ShotColors = readonly [string, string];
type CaptionLayout = { lines: string[]; ascent: number; descent: number };

const captionCache = new WeakMap<AnimationTimeline, Map<string, CaptionLayout>>();
const colorCache = new WeakMap<HTMLImageElement, { source: string; colors: ShotColors }>();
const transitionSurfaces = new WeakMap<CanvasRenderingContext2D, CanvasRenderingContext2D>();
const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

function dimensions(aspect: AnimationOptions["aspect"]): [number, number] {
  if (aspect === "9:16") return [720, 1280];
  if (aspect === "1:1") return [960, 960];
  return [1280, 720];
}

function validStorageKey(key: string): boolean {
  // Mirror the portable storage segment rules without importing Node filesystem code.
  return key.length > 0 && key.length <= 240 && key !== "." && key !== ".."
    && !CONTROL_OR_BACKSLASH.test(key) && !/[<>:"/|?*%]/.test(key)
    && !/[. ]$/.test(key) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(key);
}

function checkedPath(path: string): string[] | null {
  try {
    const parts = path.split("/").map((part) => decodeURIComponent(part));
    return parts.some((part) => part === "." || part === ".." || CONTROL_OR_BACKSLASH.test(part) || part.includes("/")) ? null : parts;
  } catch {
    return null;
  }
}

function isHttpImageUrl(value: string): boolean {
  // Require an explicit, well-formed authority before URL can normalize it.
  const http = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(value);
  if (!http || !checkedPath(http[1])) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.username && !url.password);
  } catch {
    return false;
  }
}

function imageSource(raw: string): string | null {
  const source = raw.trim();
  if (!source || CONTROL_OR_BACKSLASH.test(source)) return null;
  if (source.startsWith("file://")) {
    const key = source.slice("file://".length);
    // This prefix identifies an entry in ComicPedia's image storage.
    return validStorageKey(key) ? IMAGE_ROUTE + encodeURIComponent(key) : null;
  }
  const base64 = /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,([A-Za-z0-9+/ ]+={0,2})$/i.exec(source);
  if (base64) {
    const payload = base64[1].replaceAll(" ", "");
    return payload && payload.length % 4 !== 1 && (!payload.includes("=") || payload.length % 4 === 0) ? source : null;
  }
  if (/\s|%(?![\da-f]{2})/i.test(source)) return null;
  if (source.startsWith("blob:")) return isHttpImageUrl(source.slice(5)) ? source : null;
  if (!source.startsWith("/")) return isHttpImageUrl(source) ? source : null;
  if (source.startsWith("//")) return null;

  const path = source.split(/[?#]/, 1)[0];
  const parts = checkedPath(path);
  if (!parts) return null;
  // The image endpoint has a single dynamic segment and decodes its key.
  if (parts[1] === "api" && parts[2] === "images" && (parts.length !== 4 || !validStorageKey(parts[3]))) return null;
  return source;
}

function shotSeconds(panel: ComicPanel, value: number | "auto", caption: string): number {
  if (value !== "auto") return Math.min(12, Math.max(1, Number.isFinite(value) ? value : 1));
  if (panel.duration !== undefined && Number.isFinite(panel.duration)) return Math.min(12, Math.max(1, panel.duration));
  const textLength = Array.from(caption.replace(/\s/g, "")).length;
  return Math.min(12, Math.max(1.2, textLength / 5));
}

export function buildTimeline(panels: readonly ComicPanel[], options: AnimationOptions): AnimationTimeline {
  const [width, height] = dimensions(options.aspect);
  const skipped: number[] = [];
  const shots: AnimationShot[] = [];
  let cursor = 0;
  panels.forEach((panel, index) => {
    const src = panel.status === "completed" && panel.imageUrl ? imageSource(panel.imageUrl) : null;
    if (!src) { skipped.push(index); return; }
    const caption = panel.dialogue?.trim() || panel.scene?.trim() || "";
    const duration = Math.round(shotSeconds(panel, options.seconds, caption) * 1000);
    shots.push({
      index,
      src,
      startMs: cursor,
      endMs: cursor + duration,
      caption,
      transition: panel.transition,
    });
    cursor += duration;
  });
  return { width, height, fps: FPS, durationMs: cursor, shots, options: { ...options }, skipped };
}

function loaded(image: HTMLImageElement | undefined): image is HTMLImageElement {
  return Boolean(image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0);
}

function getShotColors(image: HTMLImageElement): ShotColors {
  const source = image.currentSrc || image.src;
  const cached = colorCache.get(image);
  if (cached && cached.source === source) return cached.colors;
  let colors: ShotColors = DEFAULT_COLORS;
  try {
    const sample = image.ownerDocument?.createElement("canvas");
    if (sample) {
      sample.width = 4;
      sample.height = 4;
      const context = sample.getContext("2d", { willReadFrequently: true });
      if (context) {
        context.drawImage(image, 0, 0, 4, 4);
        const pixels = context.getImageData(0, 0, 4, 4).data;
        const summarize = (start: number, end: number, shade: number) => {
          const totals = [0, 0, 0];
          let totalAlpha = 0;
          for (let at = start; at < end; at += 4) {
            const alpha = pixels[at + 3] / 255;
            totalAlpha += alpha;
            for (let channel = 0; channel < totals.length; channel++) totals[channel] += pixels[at + channel] * alpha;
          }
          return totalAlpha > 0
            ? `rgb(${totals.map((total) => Math.round(7 + total * shade / totalAlpha)).join(",")})`
            : DEFAULT_COLORS[shade > .1 ? 0 : 1];
        };
        colors = [summarize(0, 32, .24), summarize(32, 64, .12)];
      }
    }
  } catch {
    // A detached, unavailable or cross-origin sample can always use the default palette.
  }
  colorCache.set(image, { source, colors });
  return colors;
}

function drawBackground(ctx: CanvasRenderingContext2D, timeline: AnimationTimeline, image?: HTMLImageElement): void {
  const [start, end] = image ? getShotColors(image) : DEFAULT_COLORS;
  const gradient = ctx.createLinearGradient(0, 0, timeline.width, timeline.height);
  gradient.addColorStop(0, start);
  gradient.addColorStop(1, end);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, timeline.width, timeline.height);
}

function drawShot(
  ctx: CanvasRenderingContext2D,
  timeline: AnimationTimeline,
  shot: AnimationShot,
  image: HTMLImageElement,
  progress: number,
  transitionScale = 1,
): void {
  drawBackground(ctx, timeline, image);
  const direction = shot.index % 2 === 0 ? 1 : -1;
  const cinematic = timeline.options.motion === "cinematic";
  const motionScale = cinematic ? .965 + (direction > 0 ? progress : 1 - progress) * .03 : 1;
  const scale = Math.min(timeline.width / image.naturalWidth, timeline.height / image.naturalHeight) * motionScale * transitionScale;
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  const gapX = Math.max(0, timeline.width - width) / 2;
  const gapY = Math.max(0, timeline.height - height) / 2;
  const panX = cinematic ? (progress - .5) * direction * Math.min(20, gapX) : 0;
  const panY = cinematic ? (progress - .5) * direction * Math.min(12, gapY) : 0;
  ctx.drawImage(image, gapX + panX, gapY + panY, width, height);
}

function wrapCaption(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  const fits = (line: string) => ctx.measureText(line).width <= maxWidth;
  for (const paragraph of text.split(/\r\n|[\r\n]/)) {
    const clean = paragraph.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
    if (!clean) continue;
    const chars = graphemes ? Array.from(graphemes.segment(clean), ({ segment }) => segment) : Array.from(clean);
    const atoms: string[] = [];
    let atom = "";
    chars.forEach((char, index) => {
      atom += char;
      // Keep closing punctuation with its predecessor and opening punctuation
      // with the next visible glyph, including optional spaces between them.
      let next = index + 1;
      while (chars[next] === " ") next++;
      if (!OPENING.has(char) && !CLOSING.has(chars[next]) && !(char === " " && atom !== " " && OPENING.has(chars[index - 1]))) {
        atoms.push(atom);
        atom = "";
      }
    });
    if (atom) atoms.push(atom);
    let line = "";
    for (const token of atoms) {
      const candidate = line ? line + token : token.trimStart();
      if (line && !fits(candidate.trimEnd())) {
        lines.push(line.trimEnd());
        line = token.trimStart();
      } else {
        line = candidate;
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
  }
  return lines;
}

function drawCaption(ctx: CanvasRenderingContext2D, timeline: AnimationTimeline, shot: AnimationShot, progress: number): void {
  if (!timeline.options.captions || !shot.caption.trim()) return;
  const fontSize = Math.max(18, Math.round(timeline.height * .035));
  const outerMargin = Math.round(timeline.width * .055);
  const innerPad = Math.max(12, Math.round(fontSize * .44));
  const maxWidth = timeline.width - 2 * (outerMargin + innerPad);
  let cache = captionCache.get(timeline);
  if (!cache) { cache = new Map(); captionCache.set(timeline, cache); }
  ctx.save();
  ctx.font = `500 ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let layout = cache.get(shot.caption);
  if (!layout) {
    const lines = wrapCaption(ctx, shot.caption, maxWidth);
    const metrics = ctx.measureText(lines.join(""));
    layout = {
      lines,
      ascent: Math.max(fontSize * .85, metrics.actualBoundingBoxAscent || 0),
      descent: Math.max(fontSize * .24, metrics.actualBoundingBoxDescent || 0),
    };
    cache.set(shot.caption, layout);
  }
  const lineHeight = Math.ceil(Math.max(fontSize * 1.35, layout.ascent + layout.descent + 4));
  const pageSize = Math.max(1, Math.min(3, Math.floor(timeline.height * .23 / lineHeight)));
  const pageCount = Math.ceil(layout.lines.length / pageSize);
  const page = Math.max(0, Math.min(pageCount - 1, Math.floor(progress * pageCount)));
  const lines = layout.lines.slice(page * pageSize, (page + 1) * pageSize);
  if (lines.length) {
    const padY = Math.max(8, Math.round(fontSize * .3));
    const bottom = timeline.height - Math.max(24, Math.round(timeline.height * .04));
    const lastBaseline = bottom - padY - layout.descent;
    const firstBaseline = lastBaseline - (lines.length - 1) * lineHeight;
    const top = firstBaseline - layout.ascent - padY;
    ctx.fillStyle = "rgba(0,0,0,.76)";
    ctx.fillRect(outerMargin, top, timeline.width - 2 * outerMargin, bottom - top);
    ctx.fillStyle = "#fff";
    lines.forEach((line, index) => ctx.fillText(line, timeline.width / 2, firstBaseline + index * lineHeight, maxWidth));
  }
  ctx.restore();
}

function transitionSurface(ctx: CanvasRenderingContext2D, { width, height }: AnimationTimeline): CanvasRenderingContext2D | null {
  let surface = transitionSurfaces.get(ctx);
  if (!surface) {
    const created = ctx.canvas?.ownerDocument?.createElement("canvas").getContext("2d");
    if (!created) return null;
    surface = created;
    transitionSurfaces.set(ctx, surface);
  }
  if (surface.canvas.width !== width) surface.canvas.width = width;
  if (surface.canvas.height !== height) surface.canvas.height = height;
  return surface;
}

function slideShot(ctx: CanvasRenderingContext2D, timeline: AnimationTimeline, shot: AnimationShot, image: HTMLImageElement, progress: number, offset: number): void {
  ctx.save();
  ctx.translate(offset, 0);
  drawShot(ctx, timeline, shot, image, progress);
  ctx.restore();
}

function dissolveShot(ctx: CanvasRenderingContext2D, timeline: AnimationTimeline, shot: AnimationShot, image: HTMLImageElement, progress: number, incoming: number): void {
  const columns = 10;
  const rows = 8;
  const tiles = columns * rows;
  const revealed = Math.floor(incoming * tiles);
  if (!revealed) return;
  ctx.save();
  ctx.beginPath();
  for (let tile = 0; tile < revealed; tile++) {
    // 37 and 80 are coprime, ensuring every tile appears exactly once.
    const index = (tile * 37 + shot.index * 13) % tiles;
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x0 = Math.round(column * timeline.width / columns);
    const x1 = Math.round((column + 1) * timeline.width / columns);
    const y0 = Math.round(row * timeline.height / rows);
    const y1 = Math.round((row + 1) * timeline.height / rows);
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
  }
  ctx.clip();
  drawShot(ctx, timeline, shot, image, progress);
  ctx.restore();
}

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  timeline: AnimationTimeline,
  images: ReadonlyMap<string, HTMLImageElement>,
  timeMs: number,
): void {
  const t = Math.max(0, Math.min(Math.max(0, timeline.durationMs - 1), Number.isNaN(timeMs) ? 0 : timeMs));
  const position = timeline.shots.findIndex(({ startMs, endMs }) => t >= startMs && t < endMs);
  const shot = timeline.shots[position];
  const image = shot ? images.get(shot.src) : undefined;
  if (!shot || !loaded(image)) { drawBackground(ctx, timeline); return; }
  const progress = (t - shot.startMs) / Math.max(1, shot.endMs - shot.startMs);
  const previousShot = timeline.shots[position - 1];
  const previous = previousShot ? images.get(previousShot.src) : undefined;
  const transition = timeline.options.transition === "auto" ? (shot.transition ?? "fade") : timeline.options.transition;
  const transitionMs = Math.min(450, (shot.endMs - shot.startMs) / 3);
  const incoming = Math.min(1, (t - shot.startMs) / transitionMs);

  if (transition === "cut" || !previousShot || !loaded(previous) || incoming >= 1) {
    drawShot(ctx, timeline, shot, image, progress);
    drawCaption(ctx, timeline, shot, progress);
    return;
  }

  if (transition === "slide") {
    const ease = incoming * incoming * (3 - 2 * incoming);
    const offset = Math.round(ease * timeline.width);
    slideShot(ctx, timeline, previousShot, previous, 1, -offset);
    slideShot(ctx, timeline, shot, image, progress, timeline.width - offset);
  } else {
    drawShot(ctx, timeline, previousShot, previous, 1);
    if (transition === "dissolve") {
      dissolveShot(ctx, timeline, shot, image, progress, incoming);
    } else if (incoming > 0) {
      const ease = 1 - (1 - incoming) ** 3;
      const scale = transition === "zoom" ? .80 + .20 * ease : 1;
      // Composite one opaque incoming surface, so different image aspect ratios
      // cannot leave the outgoing image behind the letterbox.
      const surface = transitionSurface(ctx, timeline);
      ctx.save();
      ctx.globalAlpha = transition === "zoom" ? ease : incoming;
      if (surface) {
        drawShot(surface, timeline, shot, image, progress, scale);
        ctx.drawImage(surface.canvas, 0, 0);
      } else {
        drawShot(ctx, timeline, shot, image, progress, scale);
      }
      ctx.restore();
    }
  }

  if (incoming < .5) {
    drawCaption(ctx, timeline, previousShot, 1);
  } else {
    drawCaption(ctx, timeline, shot, progress);
  }
}
