import { modelRequestBody } from "../providers/modelRequestBody";
import { modelEndpoint, type ModelOperation } from "../providers/endpoints";
import { PartialLLMConfig } from "../types";
import { withRetry } from "../retryQueue";
import { isUrlSafe, PROXY_TIMEOUT_MS } from "../security";

function getModelEndpoint(apiUrl: string, operation: ModelOperation): string {
  try {
    return modelEndpoint(apiUrl, operation);
  } catch {
    throw new Error("LLM API 地址无效，请检查配置");
  }
}

/**
 * 检测是否在浏览器环境运行
 */
function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

/**
 * 服务端直连：直接调用外部 LLM API（不走代理）
 */
async function fetchDirect(
  targetUrl: string,
  headers: Record<string, string>,
  payload: unknown
): Promise<Response> {
  // SSRF 防护：校验目标 URL
  const urlCheck = isUrlSafe(targetUrl);
  if (!urlCheck.safe) {
    throw new Error(urlCheck.reason);
  }

  const forwardHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    ...headers,
  };

  try {
    return await fetch(targetUrl, {
      method: "POST",
      redirect: "error",
      headers: forwardHeaders,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("无法连接 LLM API，请检查网络或配置");
  }
}

/**
 * 客户端代理：通过 /api/llm 路由调用
 */
async function fetchProxy(
  proxyPath: string,
  targetUrl: string,
  headers: Record<string, string>,
  payload: unknown,
  reference?: PartialLLMConfig,
  signal?: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(proxyPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(modelRequestBody(reference, targetUrl, headers, payload)),
      signal,
    });
  } catch {
    if (signal?.aborted) throw new DOMException("请求已取消", "AbortError");
    throw new Error("无法连接 LLM API，请检查网络或配置");
  }
}

/**
 * 根据环境选择调用方式
 */
async function fetchLLM(
  targetUrl: string,
  headers: Record<string, string>,
  payload: unknown,
  reference?: PartialLLMConfig,
  proxyPath: string = "/api/llm"
): Promise<Response> {
  if (isBrowser()) {
    return fetchProxy(proxyPath, targetUrl, headers, payload, reference);
  } else {
    return fetchDirect(targetUrl, headers, payload);
  }
}

/** SSE 流式 chunk 回调：每次收到新文本时触发 */
export type StreamChunkCallback = (chunk: string, accumulated: string) => void;

/** LLM 配置 */
export interface LLMConfig extends PartialLLMConfig {
  apiUrl: string;
  apiKey: string;
  model: string;
  provider: "openai-compatible" | "anthropic";
}

/** 获取 LLM 配置 */
export function getLLMConfig(overrides?: PartialLLMConfig): LLMConfig {
  const apiUrl = overrides?.apiUrl;
  const apiKey = overrides?.apiKey || "";
  const model = overrides?.model || "gpt-4o-mini";
  const provider = (overrides?.provider || "openai-compatible") as LLMConfig["provider"];

  if (!apiUrl) {
    throw new Error("未配置 LLM API，请在设置页面配置 API URL");
  }

  return { apiUrl, apiKey, model, provider, ...(overrides?.configId ? { configId: overrides.configId, configRole: overrides.configRole } : {}) };
}

/** 通用 LLM 调用（自动路由 OpenAI/Anthropic，通过 /api/llm 代理） */
export async function callLLM(prompt: string, overrides?: PartialLLMConfig): Promise<string> {
  const config = getLLMConfig(overrides);
  if (config.provider === "anthropic") {
    return callAnthropic(prompt, config);
  }
  return callOpenAICompatible(prompt, config);
}

async function readTextResponse(response: Response, provider: LLMConfig["provider"]): Promise<string> {
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("LLM API 返回了无效的 JSON 响应");
  }
  const content = provider === "anthropic" ? data?.content?.[0]?.text : data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new Error("LLM API 响应缺少文字内容");
  }
  return content;
}

/** 调用 OpenAI 兼容 API (支持 OpenAI, DeepSeek, Groq, Together, 本地 Ollama 等) */
export async function callOpenAICompatible(prompt: string, config: LLMConfig): Promise<string> {
  const requestBody = {
    model: config.model,
    messages: [{ role: "user", content: prompt }],
  };

  // 兼容只填根路径的情况（如 deepseek 仅填 https://api.deepseek.com/v1）
  const normalizedUrl = getModelEndpoint(config.apiUrl, "chat");

  const doRequest = async () => {
    const response = await fetchLLM(
      normalizedUrl,
      config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
      requestBody, config
    );

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      console.error("[LLM] 上游请求失败", { status: response.status });
      if (response.status === 429 || response.status >= 500) {
        throw new Error(`LLM 暂时不可用: ${response.status}`);
      }
      throw new Error(`LLM API 错误 (${response.status})，请检查 api_url/model/key 是否正确。`);
    }

    return readTextResponse(response, "openai-compatible");
  };

  try {
    return await withRetry(doRequest, { maxRetries: 3, baseDelay: 1200, maxDelay: 15000 });
  } catch (err) {
    // 提供更友好的提示
    throw new Error(
      err instanceof Error
        ? err.message
        : "LLM 服务繁忙或暂时不可用，请稍后重试。"
    );
  }
}

/** 调用 Anthropic API */
export async function callAnthropic(prompt: string, config: LLMConfig): Promise<string> {
  const doRequest = async () => {
    const anthropicPayload = {
      model: config.model,
      max_tokens: 2048,
      messages: [{ role: "user", content: prompt }],
    };

    const response = await fetchLLM(
      getModelEndpoint(config.apiUrl, "messages"),
      {
        "x-api-key": config.apiKey,
        "anthropic-version": "2023-06-01",
      },
      anthropicPayload, config
    );

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      console.error("[LLM] Anthropic 上游请求失败", { status: response.status });
      if (response.status === 429 || response.status >= 500) {
        throw new Error(`LLM 暂时不可用: ${response.status}`);
      }
      throw new Error(`Anthropic API 错误: ${response.status}`);
    }

    return readTextResponse(response, "anthropic");
  };

  try {
    return await withRetry(doRequest, { maxRetries: 3, baseDelay: 1200, maxDelay: 15000 });
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `LLM 服务繁忙或暂时不可用，请稍后重试。${err.message}`
        : "LLM 服务繁忙或暂时不可用，请稍后重试。"
    );
  }
}

// ============================================================
// SSE 流式调用
// ============================================================

/**
 * 解析 SSE 流并提取文本增量。
 * 同时支持 OpenAI (delta.content) 和 Anthropic (content_block_delta) 格式。
 */
async function parseSSEStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  provider: "openai-compatible" | "anthropic",
  onChunk: StreamChunkCallback,
): Promise<string> {
  const decoder = new TextDecoder();
  let accumulated = "";
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read().catch(() => {
        throw new Error("读取 LLM 流式响应失败");
      });
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(":")) continue;
        if (!trimmed.startsWith("data: ")) continue;
        const data = trimmed.slice(6);
        if (data === "[DONE]") return accumulated;

        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          // Ignore malformed SSE data only, not exceptions from the consumer.
          continue;
        }
        if (parsed?.error || parsed?.type === "error") {
          throw new Error("LLM 上游流式生成失败");
        }
        const text = provider === "anthropic"
          ? (parsed?.type === "content_block_delta" ? parsed.delta?.text : undefined)
          : parsed?.choices?.[0]?.delta?.content;
        if (typeof text === "string" && text) {
          accumulated += text;
          onChunk(text, accumulated);
        }
      }
    }
    return accumulated;
  } finally {
    // Stop consuming after DONE or a superseded task callback. This releases
    // the local reader; it is not proof of cancellation at the model provider.
    try { await reader.cancel(); } catch { /* Preserve the original error. */ }
    reader.releaseLock();
  }
}

/** 流式调用 OpenAI 兼容 API */
export async function callOpenAICompatibleStream(
  prompt: string,
  config: LLMConfig,
  onChunk: StreamChunkCallback,
  signal?: AbortSignal,
): Promise<string> {
  const requestBody = {
    stream: true,
    model: config.model,
    messages: [{ role: "user", content: prompt }],
  };

  const normalizedUrl = getModelEndpoint(config.apiUrl, "chat");

  const response = isBrowser()
    ? await fetchProxy("/api/llm-stream", normalizedUrl, { Authorization: `Bearer ${config.apiKey}` }, requestBody, config, signal)
    : await fetchDirect(normalizedUrl, { Authorization: `Bearer ${config.apiKey}` }, requestBody);

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    console.error("[LLM Stream] 上游请求失败", { status: response.status });
    throw new Error(`LLM 流式响应错误 (${response.status})`);
  }

  if (!response.body) {
    throw new Error("响应不包含可读流");
  }

  return parseSSEStream(response.body.getReader(), "openai-compatible", onChunk);
}

/** 流式调用 Anthropic API */
export async function callAnthropicStream(
  prompt: string,
  config: LLMConfig,
  onChunk: StreamChunkCallback,
  signal?: AbortSignal,
): Promise<string> {
  const payload = {
    stream: true,
    model: config.model,
    max_tokens: 2048,
    messages: [{ role: "user", content: prompt }],
  };

  const response = isBrowser()
    ? await fetchProxy("/api/llm-stream", getModelEndpoint(config.apiUrl, "messages"), {
        "x-api-key": config.apiKey, "anthropic-version": "2023-06-01",
      }, payload, config, signal)
    : await fetchDirect(
        getModelEndpoint(config.apiUrl, "messages"),
        {
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
        },
        payload
      );

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    console.error("[Anthropic Stream] 上游请求失败", { status: response.status });
    throw new Error(`Anthropic 流式响应错误 (${response.status})`);
  }

  if (!response.body) {
    throw new Error("响应不包含可读流");
  }

  return parseSSEStream(response.body.getReader(), "anthropic", onChunk);
}

// ============================================================
// 带完整 messages 的 LLM 调用
// ============================================================

/** OpenAI 兼容 API — 支持完整 messages 数组 + 低 temperature */
export async function callOpenAIWithMessages(
  messages: Array<{ role: string; content: string }>,
  config: LLMConfig
): Promise<string> {
  const requestBody = {
    model: config.model,
    messages,
    temperature: 0.3,
  };

  const normalizedUrl = getModelEndpoint(config.apiUrl, "chat");

  const doRequest = async () => {
    const response = await fetchLLM(
      normalizedUrl,
      config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
      requestBody, config
    );

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      console.error("[LLM] 上游请求失败", { status: response.status });
      if (response.status === 429 || response.status >= 500) {
        throw new Error(`LLM 暂时不可用: ${response.status}`);
      }
      throw new Error(`LLM API 错误 (${response.status})`);
    }

    return readTextResponse(response, "openai-compatible");
  };

  return await withRetry(doRequest, { maxRetries: 3, baseDelay: 1200, maxDelay: 15000 });
}

/** Anthropic API — 支持 system prompt + 完整 messages 数组 + 低 temperature */
export async function callAnthropicWithMessages(
  systemPrompt: string,
  messages: Array<{ role: string; content: string }>,
  config: LLMConfig
): Promise<string> {
  const doRequest = async () => {
    const anthropicPayload = {
      model: config.model,
      max_tokens: 2048,
      system: systemPrompt,
      messages,
      temperature: 0.3,
    };

    const response = await fetchLLM(
      getModelEndpoint(config.apiUrl, "messages"),
      {
        "x-api-key": config.apiKey,
        "anthropic-version": "2023-06-01",
      },
      anthropicPayload, config
    );

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      console.error("[LLM] Anthropic 上游请求失败", { status: response.status });
      if (response.status === 429 || response.status >= 500) {
        throw new Error(`LLM 暂时不可用: ${response.status}`);
      }
      throw new Error(`Anthropic API 错误: ${response.status}`);
    }

    return readTextResponse(response, "anthropic");
  };

  return await withRetry(doRequest, { maxRetries: 3, baseDelay: 1200, maxDelay: 15000 });
}
