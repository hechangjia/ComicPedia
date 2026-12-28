import { buildExportPlan, checkedCanvasSize, defaultExportOptions, safeExportFilename, type ExportOptions } from "./options";
import { ComicPanel } from "../types";
import {
  getWatermarkText,
  loadImage,
  triggerBlobDownload,
  canvasToBlob,
  dateSuffix,
  measureTextLines,
  wrapText,
} from "./shared";

// ============================================================
// 下载单张图片
// ============================================================

/** 下载单张图片 */
export async function downloadSingleImage(imageUrl: string, filename: string): Promise<void> {
  try {
    if (imageUrl.startsWith("data:")) {
      const link = document.createElement("a");
      link.href = imageUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    const response = await fetch(imageUrl);
    const blob = await response.blob();
    triggerBlobDownload(blob, filename);
  } catch (error) {
    console.error("Download failed:", error);
    throw error;
  }
}

// ============================================================
// 合成漫画大图 — 动态文字区高度
// ============================================================

export interface PngPanelLayout {
  x: number;
  width: number;
  imageHeight: number;
}

export interface PngRowLayout {
  panelIndices: number[];
  height: number;
  layouts: PngPanelLayout[];
}

/** Legacy row height helper retained for callers that only need fixed-width estimates. */
export function computePngRowImageHeights(
  imageSizes: Array<{ width: number; height: number } | null>,
  columns: 1 | 2 | 3,
  panelWidth = 512,
): number[] {
  const rows = Math.ceil(imageSizes.length / columns);
  return Array.from({ length: rows }, (_, row) => {
    let height = 1;
    for (let col = 0; col < columns; col++) {
      const image = imageSizes[row * columns + col];
      if (image && image.width > 0 && image.height > 0) {
        height = Math.max(height, Math.round(panelWidth * image.height / image.width));
      }
    }
    return height;
  });
}

const MAX_PNG_ROW_IMAGE_HEIGHT = 760;
const MIN_PNG_PANEL_WIDTH = 160;

/**
 * Lay out a row at one natural image height. Widths follow each source aspect
 * ratio, so a portrait and landscape panel share height without blank cells.
 */
export function computePngCompactRows(
  imageSizes: Array<{ width: number; height: number } | null>,
  columns: 1 | 2 | 3,
  panelWidth = 512,
  gap = 20,
): PngRowLayout[] {
  const rows: PngRowLayout[] = [];
  const contentWidth = columns * panelWidth + (columns - 1) * gap;
  const dimensions = imageSizes.map((image) => image && Number.isFinite(image.width) && Number.isFinite(image.height) && image.width > 0 && image.height > 0 ? image : { width: 1, height: 1 });
  const ratios = dimensions.map(image => image.width / image.height);
  const extreme = (ratio: number) => ratio < 1 / 3 || ratio > 3;

  for (let start = 0; start < dimensions.length;) {
    // Extreme ratios get their own bounded row, preserving the picture without
    // reducing adjacent ordinary panels to slivers.
    let count = 1;
    if (!extreme(ratios[start])) {
      while (count < columns && start + count < dimensions.length && !extreme(ratios[start + count])) count++;
    }
    const rowRatios = ratios.slice(start, start + count);
    const rowWidth = count * panelWidth;
    const minimumWidth = Math.min(MIN_PNG_PANEL_WIDTH, panelWidth);
    const widthAtHeight = (height: number) => rowRatios.reduce((sum, ratio) => sum + Math.max(minimumWidth, height * ratio), 0);
    let low = 0;
    let high = Math.min(MAX_PNG_ROW_IMAGE_HEIGHT, rowWidth / rowRatios.reduce((sum, ratio) => sum + ratio, 0));
    // The minimum text widths may need slightly more room than the natural
    // image widths. Find a height fitting the row while keeping those columns.
    if (widthAtHeight(high) > rowWidth) {
      for (let iteration = 0; iteration < 40; iteration++) {
        const middle = (low + high) / 2;
        if (widthAtHeight(middle) <= rowWidth) low = middle;
        else high = middle;
      }
      high = low;
    }
    const imageHeight = Math.max(1, high);
    const widths = rowRatios.map(ratio => Math.max(minimumWidth, imageHeight * ratio));
    const occupiedWidth = widths.reduce((sum, width) => sum + width, 0) + gap * (count - 1);
    let x = Math.max(0, (contentWidth - occupiedWidth) / 2);
    const layouts = widths.map(width => {
      const layout = { x, width, imageHeight };
      x += width + gap;
      return layout;
    });
    rows.push({ panelIndices: Array.from({ length: count }, (_, index) => start + index), height: imageHeight, layouts });
    start += count;
  }
  return rows;
}

/** 合成漫画为单张图片（含说明文字） */
export async function renderComicCanvas(panels: ComicPanel[], title: string, options: ExportOptions = defaultExportOptions("png")): Promise<HTMLCanvasElement> {
  const plan = buildExportPlan(panels, { ...options, format: "png" });
  const validPanels = plan.entries.map(entry => entry.panel);
  if (validPanels.length === 0) throw new Error("没有可用的图片");

  const cols = options.png.columns;
  const panelSize = 512;
  const padding = 20;
  const titleHeight = 60;
  const fontSize = 14;
  const lineHeight = 18;
  const textPaddingY = 10;

  // 预加载图片并按原始宽高比计算每行高度，避免宽屏漫画被塞进正方形造成大片空白。
  const loadedImages = await Promise.all(validPanels.map(async (panel) => {
    if (!panel.imageUrl) return null;
    try { return await loadImage(panel.imageUrl); }
    catch (e) { throw new Error(`图片读取失败：${e instanceof Error ? e.message : "请检查图片"}`); }
  }));
  const compactRows = computePngCompactRows(loadedImages.map((img) => img ? { width: img.width, height: img.height } : null), cols, panelSize, padding);
  const rowImageHeights = compactRows.map((row) => row.height);
  const rows = compactRows.length;
  const panelLayouts: PngPanelLayout[] = [];
  const panelRows: number[] = [];
  compactRows.forEach((row, rowIndex) => row.panelIndices.forEach((panelIndex, position) => {
    panelLayouts[panelIndex] = row.layouts[position];
    panelRows[panelIndex] = rowIndex;
  }));

  const tempCanvas = document.createElement("canvas");
  const tempCtx = tempCanvas.getContext("2d")!;
  tempCtx.font = `bold ${fontSize}px 'Microsoft YaHei', 'PingFang SC', sans-serif`;
  const textHeights = validPanels.map((panel, index) => {
    const text = [panel.dialogue, panel.scene !== panel.dialogue ? panel.scene : ""].filter(Boolean).join(" — ");
    if (!text) return textPaddingY * 2;
    const lines = measureTextLines(tempCtx, text, panelLayouts[index].width - 10);
    return lines * lineHeight + textPaddingY * 2;
  });
  const rowTextHeights: number[] = [];
  for (let r = 0; r < rows; r++) {
    let maxH = 0;
    for (const index of compactRows[r].panelIndices) maxH = Math.max(maxH, textHeights[index] ?? 0);
    rowTextHeights.push(maxH);
  }

  const canvasWidth = cols * panelSize + (cols + 1) * padding;
  const canvasHeight = Math.ceil(rowImageHeights.reduce((sum, h, i) => sum + h + rowTextHeights[i], 0)
    + (rows + 1) * padding + titleHeight);

  checkedCanvasSize(canvasWidth * options.png.scale, canvasHeight * options.png.scale);
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth * options.png.scale; canvas.height = canvasHeight * options.png.scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(options.png.scale, options.png.scale);

  // 白色背景
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // 绘制标题
  ctx.fillStyle = "#333333";
  ctx.font = "bold 28px 'Microsoft YaHei', 'PingFang SC', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, canvasWidth / 2, 40);

  // 绘制每个面板
  let accumulatedY = titleHeight + padding;
  for (let i = 0; i < validPanels.length; i++) {
    const panel = validPanels[i];
    if (!panel.imageUrl) continue;

    try {
      const img = loadedImages[i];
      if (!img) continue;
      const row = panelRows[i];
      const compactLayout = panelLayouts[i];
      const x = padding + compactLayout.x;

      // 在每行第一列时更新 accumulatedY（跳过第 0 行）
      if (compactRows[row].panelIndices[0] === i && row > 0) {
        accumulatedY += rowImageHeights[row - 1] + rowTextHeights[row - 1] + padding;
      }
      const panelY = accumulatedY;

      // 绘制边框
      ctx.strokeStyle = "#e0e0e0";
      ctx.lineWidth = 2;
      const imageHeight = compactLayout.imageHeight;
      const imageWidth = compactLayout.width;
      ctx.strokeRect(x - 1, panelY - 1, imageWidth + 2, imageHeight + 2);

      // 绘制图片
      const scale = Math.min(imageWidth / img.width, imageHeight / img.height);
      const width = img.width * scale, height = img.height * scale;
      ctx.drawImage(img, x + (imageWidth - width) / 2, panelY + (imageHeight - height) / 2, width, height);

      // 绘制面板编号
      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.beginPath();
      ctx.arc(x + Math.min(20, imageWidth / 2), panelY + 20, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(plan.entries[i].number), x + Math.min(20, imageWidth / 2), panelY + 25);

      // 图片下方完整对话文字
      if ([panel.dialogue, panel.scene !== panel.dialogue ? panel.scene : ""].filter(Boolean).join(" — ")) {
        const textY = panelY + imageHeight + textPaddingY;
        ctx.textAlign = "left";
        ctx.fillStyle = "#333333";
        ctx.font = `bold ${fontSize}px 'Microsoft YaHei', 'PingFang SC', sans-serif`;
        wrapText(ctx, [panel.dialogue, panel.scene !== panel.dialogue ? panel.scene : ""].filter(Boolean).join(" — "), x + 5, textY + 5, imageWidth - 10, lineHeight);
      }
    } catch (e) {
      throw new Error(`第 ${plan.entries[i].number} 格图片读取失败：${e instanceof Error ? e.message : "请检查图片"}`);
    }
  }

  if (options.attribution) {
    ctx.fillStyle = "#666"; ctx.font = "12px sans-serif"; ctx.textAlign = "right";
    ctx.fillText(options.attribution, canvasWidth - padding, canvasHeight - 5, canvasWidth - padding * 2);
  }
  return canvas;
}

export async function downloadComicAsImage(panels: ComicPanel[], title: string, options: ExportOptions = defaultExportOptions("png")): Promise<void> {
  const canvas = await renderComicCanvas(panels, title, options);
  const blob = await canvasToBlob(canvas);
  canvas.width = 0; canvas.height = 0;
  if (!blob) throw new Error("PNG 编码失败，请减少分镜或分辨率。");
  triggerBlobDownload(blob, `${safeExportFilename(title)}_${dateSuffix()}.png`);
}

// ============================================================
// 分享功能
// ============================================================

/** 合成漫画长图并返回 Blob（不触发下载） */
export async function generateComicImageBlob(panels: ComicPanel[], title: string): Promise<Blob> {
  const options = { ...defaultExportOptions("png"), includeScene: false, attribution: getWatermarkText() };
  const canvas = await renderComicCanvas(panels, title, options);
  const blob = await canvasToBlob(canvas);
  canvas.width = 0; canvas.height = 0;
  if (!blob) throw new Error("生成图片失败");
  return blob;
}

/** 复制漫画长图到剪贴板 */
export async function copyComicImageToClipboard(panels: ComicPanel[], title: string): Promise<void> {
  const blob = await generateComicImageBlob(panels, title);
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": blob }),
  ]);
}

/** 使用 Web Share API 分享漫画 */
export async function shareComic(panels: ComicPanel[], title: string): Promise<void> {
  const blob = await generateComicImageBlob(panels, title);
  const file = new File([blob], `${title}.png`, { type: "image/png" });

  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({
      title,
      text: `${title} - AI 漫画`,
      files: [file],
    });
  } else {
    throw new Error("当前浏览器不支持分享功能");
  }
}
