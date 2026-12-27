import { isUrlSafe, MAX_RESPONSE_BYTES, safeReadText, sanitizeProxyError } from "@/lib/security";

const IMAGE_URL_FETCH_TIMEOUT_MS = 30_000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

// Rendering may wait for a GPU slot before the first byte arrives. Keep the
// shorter LLM and download deadlines independent of this request.
function imageTimeoutMs(): number {
  const value = Number(process.env.COMICPEDIA_IMAGE_TIMEOUT_MS);
  return Number.isSafeInteger(value) && value >= 10_000 && value <= 1_800_000
    ? value
    : 300_000;
}

export interface ForwardImageGenerationRequestInput {
  targetUrl: string;
  headers?: Record<string, string>;
  payload?: unknown;
}

export interface ForwardRawImageGenerationResponse {
  body: string;
  contentType: string;
}

export class ImageGenerationServiceError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ImageGenerationServiceError";
    this.status = status;
  }
}

function isExternalUrl(s: string): boolean {
  return typeof s === "string" && (s.startsWith("http://") || s.startsWith("https://"));
}

const IMAGE_DOWNLOAD_REDIRECT_LIMIT = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const IMAGE_DOWNLOAD_HEADERS = [
  { "User-Agent": "Comicpedia/1.0", Accept: "image/*,*/*" },
  { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8" },
];

async function cancelResponse(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {});
}

async function fetchImageDownload(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<Response | null> {
  for (let redirects = 0; redirects <= IMAGE_DOWNLOAD_REDIRECT_LIMIT; redirects++) {
    if (!isUrlSafe(url).safe) return null;

    const response = await fetch(url, { headers, signal, redirect: "manual" });
    if (response.ok) return response;

    const location = response.headers.get("location");
    await cancelResponse(response);
    if (!REDIRECT_STATUSES.has(response.status) || !location) return null;
    url = new URL(location, url).href;
  }
  return null;
}

async function readImageDownload(response: Response): Promise<ArrayBuffer> {
  if (Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES) {
    await cancelResponse(response);
    throw new ImageGenerationServiceError("Image too large", 413);
  }

  const reader = response.body?.getReader();
  if (!reader) return new ArrayBuffer(0);

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new ImageGenerationServiceError("Image too large", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const image = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    image.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return image.buffer;
}

/** Download provider images without forwarding the provider's credentials. */
export async function downloadProviderImage(url: string): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  if (!isUrlSafe(url).safe) return null;
  const urls = [url];
  if (url.startsWith("http://")) urls.push(url.replace("http://", "https://"));

  let timedOut = false;
  for (const tryUrl of urls) {
    for (const headers of IMAGE_DOWNLOAD_HEADERS) {
      const signal = AbortSignal.timeout(IMAGE_URL_FETCH_TIMEOUT_MS);
      try {
        const response = await fetchImageDownload(tryUrl, headers, signal);
        if (!response) continue;

        const buffer = await readImageDownload(response);
        if (!buffer.byteLength) continue;
        return { buffer, contentType: response.headers.get("content-type") || "image/png" };
      } catch (error) {
        if (error instanceof ImageGenerationServiceError) throw error;
        timedOut ||= signal.aborted || (error instanceof Error && error.name === "TimeoutError");
      }
    }
  }
  if (timedOut) throw new ImageGenerationServiceError("Image download timeout", 504);
  return null;
}

async function fetchImageAsBase64(url: string): Promise<string | null> {
  try {
    const image = await downloadProviderImage(url);
    if (image) return `data:${image.contentType};base64,${Buffer.from(image.buffer).toString("base64")}`;
  } catch {
    // Keep the original provider URL when conversion fails.
  }
  return null;
}

async function resolveUrl(url: string): Promise<string> {
  if (!isExternalUrl(url)) return url;
  return (await fetchImageAsBase64(url)) ?? url;
}

async function resolveExternalImageUrls(data: Record<string, any>): Promise<void> {
  if (Array.isArray(data.data)) {
    for (const item of data.data) {
      if (item && typeof item.url === "string" && isExternalUrl(item.url)) {
        const resolved = await fetchImageAsBase64(item.url);
        if (resolved) item.url = resolved;
      }
    }
  }

  if (Array.isArray(data.choices)) {
    for (const choice of data.choices) {
      const msg = choice?.message;
      if (!msg) continue;

      if (typeof msg.content === "string") {
        const trimmed = msg.content.trim();
        if (isExternalUrl(trimmed)) {
          msg.content = await resolveUrl(trimmed);
        } else {
          const urlMatch = trimmed.match(/(https?:\/\/[^\s"'<>)]+\.(png|jpe?g|gif|webp|bmp|tiff?)(\?[^\s"'<>)]*)?)/i);
          if (urlMatch) {
            const resolved = await fetchImageAsBase64(urlMatch[0]);
            if (resolved) {
              msg.content = trimmed.replace(urlMatch[0], resolved);
            }
          }
        }
      }

      if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue;
          if (part.image_url && typeof part.image_url === "object" && typeof part.image_url.url === "string") {
            part.image_url.url = await resolveUrl(part.image_url.url);
          }
          if (typeof part.image_url === "string" && isExternalUrl(part.image_url)) {
            part.image_url = await resolveUrl(part.image_url);
          }
          if (part.type === "image" && typeof part.url === "string") {
            part.url = await resolveUrl(part.url);
          }
        }
      }
    }
  }

  if (Array.isArray(data.output)) {
    for (const item of data.output) {
      if (!item || typeof item !== "object") continue;
      if (typeof item.url === "string") {
        item.url = await resolveUrl(item.url);
      }
      if (Array.isArray(item.content)) {
        for (const part of item.content) {
          if (part && typeof part === "object" && typeof part.url === "string") {
            part.url = await resolveUrl(part.url);
          }
        }
      }
    }
  }
}

export async function forwardImageGenerationRequest(
  input: ForwardImageGenerationRequestInput,
): Promise<Record<string, unknown> | ForwardRawImageGenerationResponse> {
  const { targetUrl, headers: clientHeaders, payload } = input;
  const urlCheck = isUrlSafe(targetUrl);
  if (!urlCheck.safe) {
    throw new ImageGenerationServiceError(urlCheck.reason || "Invalid target URL", 400);
  }

  const forwardHeaders: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (clientHeaders?.Authorization) {
    forwardHeaders.Authorization = clientHeaders.Authorization;
  }

  const timeout = imageTimeoutMs();
  const signal = AbortSignal.timeout(timeout);
  let contentType: string;
  let rawText: string;
  try {
    const response = await fetch(targetUrl, {
      redirect: "error",
      method: "POST",
      headers: forwardHeaders,
      body: JSON.stringify(payload),
      signal,
    });
    if (!response.ok) {
      await cancelResponse(response);
      throw new ImageGenerationServiceError(sanitizeProxyError(response.status), response.status);
    }
    contentType = response.headers.get("content-type")?.toLowerCase() || "";
    rawText = await safeReadText(response, MAX_RESPONSE_BYTES);
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === "TimeoutError")) {
      throw new ImageGenerationServiceError(`图片生成超时（${Math.ceil(timeout / 1000)} 秒），请检查模型负载或降低并发后重试`, 504);
    }
    if (error instanceof ImageGenerationServiceError) throw error;
    throw new ImageGenerationServiceError("图片生成请求失败，请检查模型配置或服务状态", 502);
  }
  if (!contentType.includes("application/json")) {
    return {
      body: rawText,
      contentType: contentType || "text/plain",
    };
  }

  try {
    const data = JSON.parse(rawText) as Record<string, unknown>;
    try {
      await resolveExternalImageUrls(data);
    } catch {
      console.warn("[Image Proxy] Failed to resolve provider image URLs");
    }
    return data;
  } catch {
    return {
      body: rawText,
      contentType: "text/plain",
    };
  }
}
