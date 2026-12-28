import { isStorageSegment } from "@/lib/server/storageBoundary";
import { validateStyleSelection } from "@/lib/config/styleSelection";

/** Narrow JSON request bodies to object payloads before route-specific validation. */
export type JsonObject = Record<string, unknown>;

const TASK_STATUSES = new Set([
  "pending", "scripting", "script_ready", "generating", "completed", "failed",
  "created", "research_running", "script_running", "calibrating", "image_queue_running",
  "image_queue_paused", "deep_review_running", "deep_review_paused",
]);

function hasFiniteNumber(value: unknown, min?: number, max?: number): boolean {
  return typeof value === "number" && Number.isFinite(value)
    && (min === undefined || value >= min)
    && (max === undefined || value <= max);
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validate the small, security-sensitive surface used by durable task creation. */
export function validateGenerateRequest(value: JsonObject): string | null {
  if (typeof value.topic !== "string" || !value.topic.trim()) return "request.topic 必须是非空字符串";
  if (value.topic.length > 20_000) return "request.topic 过长";
  if (typeof value.style !== "string" || !value.style.trim()) return "request.style 必须是非空字符串";
  const styleError = validateStyleSelection(value);
  if (styleError) return `request 风格设置无效：${styleError}`;
  if (value.panelCount !== undefined && value.panelCount !== null
    && (!hasFiniteNumber(value.panelCount, 1, 100) || !Number.isInteger(value.panelCount))) {
    return "request.panelCount 必须是 1 到 100 的整数";
  }
  for (const key of ["seriesId", "llmConfigId", "imageConfigId", "vlmConfigId", "characterId"] as const) {
    if (value[key] !== undefined && !isStorageSegment(value[key])) return `request.${key} 无效`;
  }
  for (const key of ["llmConfig", "imageConfig", "presetSnapshot"] as const) {
    if (value[key] !== undefined && !isJsonObject(value[key])) return `request.${key} 必须是 JSON 对象`;
  }
  return null;
}

/** Validate task snapshots before image extraction or SQLite persistence. */
export function validateTaskSnapshot(value: JsonObject): string | null {
  if (!isStorageSegment(value.id)) return "task.id 无效";
  if (value.status !== undefined && (typeof value.status !== "string" || !TASK_STATUSES.has(value.status))) {
    return "task.status 无效";
  }
  if (value.progress !== undefined && (!hasFiniteNumber(value.progress, 0, 100) || !Number.isInteger(value.progress))) {
    return "task.progress 必须是 0 到 100 的整数";
  }
  for (const key of ["script", "character", "generationConfig", "serverScriptReplay"] as const) {
    if (value[key] !== undefined && !isJsonObject(value[key])) return `task.${key} 必须是 JSON 对象`;
  }
  if (value.tags !== undefined && (!Array.isArray(value.tags) || value.tags.some((tag) => typeof tag !== "string"))) {
    return "task.tags 必须是字符串数组";
  }
  if (value.favorited !== undefined && typeof value.favorited !== "boolean") return "task.favorited 必须是布尔值";
  return null;
}

/** Validate a series snapshot while preserving the lightweight sync payload shape. */
export function validateSeriesSnapshot(value: JsonObject): string | null {
  if (!isStorageSegment(value.id)) return "series.id 无效";
  if (value.title !== undefined && typeof value.title !== "string") return "series.title 必须是字符串";
  if (value.seed !== undefined && (!hasFiniteNumber(value.seed, 0, 2147483647) || !Number.isInteger(value.seed))) return "series.seed 必须是有效整数";
  if (value.contentType !== undefined && typeof value.contentType !== "string") return "series.contentType 必须是字符串";
  if (value.style !== undefined && typeof value.style !== "string") return "series.style 必须是字符串";
  if (value.style !== undefined || value.companionStyle !== undefined || value.stylePairingMode !== undefined) {
    const styleError = validateStyleSelection(value);
    if (styleError) return `series 风格设置无效：${styleError}`;
  }
  if (value.stylePairingMode !== undefined && !["single", "supporting", "contrast"].includes(String(value.stylePairingMode))) return "series.stylePairingMode 无效";
  if (value.episodes !== undefined && !Array.isArray(value.episodes)) return "series.episodes 必须是数组";
  if (Array.isArray(value.episodes)) {
    for (const episode of value.episodes) {
      if (!isJsonObject(episode) || !isStorageSegment(episode.taskId)
        || (episode.title !== undefined && typeof episode.title !== "string")
        || (episode.episodeNumber !== undefined && (!hasFiniteNumber(episode.episodeNumber, 1) || !Number.isInteger(episode.episodeNumber)))
        || (episode.status !== undefined && episode.status !== "draft" && episode.status !== "completed")) {
        return "series.episodes 包含无效条目";
      }
    }
  }
  return null;
}

export async function parseJsonObject(
  request: Request,
): Promise<{ body: JsonObject } | { error: string }> {
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return { error: "请求体不是有效 JSON" };
  }

  if (!isJsonObject(value)) {
    return { error: "请求体必须是 JSON 对象" };
  }

  return { body: value };
}
