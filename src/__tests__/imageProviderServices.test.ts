import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { downloadProviderImage, forwardImageGenerationRequest } from "@/lib/server/imageGenerationService";
import { runComfyWorkflow } from "@/lib/server/comfyuiClient";

describe("image provider services", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("runComfyWorkflow returns base64 image after prompt -> history -> view", async () => {
    const randomValue = 0.1234;
    const expectedSeed = Math.floor(randomValue * 2 ** 53);
    vi.spyOn(Math, "random").mockReturnValue(randomValue);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/prompt")) {
        const reqBody = JSON.parse(String(init?.body));
        expect(reqBody.prompt["1"].inputs.text).toBe("new prompt");
        expect(reqBody.prompt["2"].inputs.seed).toBe(expectedSeed);
        expect(reqBody.prompt["3"].inputs.width).toBe(1024);
        expect(reqBody.prompt["3"].inputs.height).toBe(768);
        return new Response(JSON.stringify({ prompt_id: "pid-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/history/pid-1")) {
        return new Response(JSON.stringify({
          "pid-1": {
            status: { completed: true },
            outputs: {
              "save-1": {
                images: [{ filename: "result.png", subfolder: "", type: "output" }],
              },
            },
          },
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/view?")) {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      throw new Error(`Unexpected fetch call: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runComfyWorkflow({
      comfyuiUrl: "http://127.0.0.1:8188/",
      workflow: {
        "1": { class_type: "CLIPTextEncode", inputs: { text: "old prompt" } },
        "2": { class_type: "KSampler", inputs: { seed: 1, positive: ["1", 0] } },
        "3": { class_type: "EmptyLatentImage", inputs: { width: 512, height: 512 } },
      },
      prompt: "new prompt",
      width: 1024,
      height: 768,
    });

    expect(result.promptId).toBe("pid-1");
    expect(result.seed).toBe(expectedSeed);
    expect(result.image).toBe("data:image/png;base64,AQID");
  });

  it("runComfyWorkflow honors explicit seed when provided", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.98765);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/prompt")) {
        const reqBody = JSON.parse(String(init?.body));
        expect(reqBody.prompt["2"].inputs.seed).toBe(424242);
        return new Response(JSON.stringify({ prompt_id: "pid-seed" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/history/pid-seed")) {
        return new Response(JSON.stringify({
          "pid-seed": {
            status: { completed: true },
            outputs: {
              "save-1": {
                images: [{ filename: "seed.png", subfolder: "", type: "output" }],
              },
            },
          },
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/view?")) {
        return new Response(new Uint8Array([4, 2]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      throw new Error(`Unexpected fetch call: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runComfyWorkflow({
      comfyuiUrl: "http://127.0.0.1:8188",
      workflow: {
        "1": { class_type: "CLIPTextEncode", inputs: { text: "old prompt" } },
        "2": { class_type: "KSampler", inputs: { seed: 1, positive: ["1", 0] } },
      },
      prompt: "seed prompt",
      seed: 424242,
    });

    expect(result.seed).toBe(424242);
  });

  it("runComfyWorkflow tolerates transient history poll failures after prompt submission", async () => {
    const fetchMock = vi.fn();
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ prompt_id: "pid-retry" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockRejectedValueOnce(new Error("temporary poll failure"))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        "pid-retry": {
          status: { completed: true },
          outputs: {
            "save-1": {
              images: [{ filename: "retry.png", subfolder: "", type: "output" }],
            },
          },
        },
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(new Uint8Array([7, 8, 9]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await runComfyWorkflow({
      comfyuiUrl: "http://127.0.0.1:8188/",
      workflow: {
        "1": { class_type: "CLIPTextEncode", inputs: { text: "old prompt" } },
        "2": { class_type: "KSampler", inputs: { seed: 1, positive: ["1", 0] } },
      },
      prompt: "retry prompt",
    });

    expect(result.promptId).toBe("pid-retry");
    expect(result.image).toBe("data:image/png;base64,BwgJ");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("forwardImageGenerationRequest parses JSON and resolves external image URLs", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://api.example.com/v1/images/generations") {
        return new Response(JSON.stringify({
          data: [{ url: "http://cdn.example.com/a.png" }],
          choices: [{ message: { content: "https://cdn.example.com/b.jpg" } }],
          output: [{ url: "https://cdn.example.com/c.webp" }],
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.includes("cdn.example.com")) {
        return new Response(new Uint8Array([255, 0, 255]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }

      throw new Error(`Unexpected fetch call: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await forwardImageGenerationRequest({
      targetUrl: "https://api.example.com/v1/images/generations",
      headers: { Authorization: "Bearer test" },
      payload: { prompt: "robot cat" },
    });

    expect(typeof result).toBe("object");
    const json = result as Record<string, any>;
    expect(json.data[0].url).toMatch(/^data:image\/png;base64,/);
    expect(json.choices[0].message.content).toMatch(/^data:image\/png;base64,/);
    expect(json.output[0].url).toMatch(/^data:image\/png;base64,/);
  });

  it("/api/image preserves upstream content-type for non-JSON success responses", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://api.example.com/raw") {
        return new Response("<svg></svg>", {
          status: 200,
          headers: { "Content-Type": "image/svg+xml" },
        });
      }
      throw new Error(`Unexpected fetch call: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const request = new NextRequest("http://localhost:3000/api/image", {
      method: "POST",
      body: JSON.stringify({
        targetUrl: "https://api.example.com/raw",
        headers: {},
        payload: { prompt: "x" },
      }),
    });

    const { POST } = await import("@/app/api/image/route");
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/svg+xml");
    expect(await response.text()).toBe("<svg></svg>");
  });
});

describe("image provider failure handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const targetUrl = "http://127.0.0.1:8080/v1/images/generations";
  const secret = "private-provider-credential";
  const privateUrl = `${targetUrl}?token=${secret}`;

  it("cancels failed generation bodies and returns only a sanitized status error", async () => {
    const cancel = vi.fn();
    const upstream = new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(privateUrl)); },
      cancel,
    }), { status: 503 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstream));
    const { POST } = await import("@/app/api/image/route");
    const response = await POST(new NextRequest("http://localhost:3000/api/image", {
      method: "POST",
      body: JSON.stringify({ targetUrl: privateUrl, headers: { Authorization: `Bearer ${secret}` }, payload: {} }),
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "上游服务暂时不可用，请稍后重试", status: 503 });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("does not expose URL or credentials from a transport exception", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error(privateUrl)));
    await expect(forwardImageGenerationRequest({ targetUrl: privateUrl })).rejects.toMatchObject({
      status: 502,
      message: "图片生成请求失败，请检查模型配置或服务状态",
    });
  });

  it.each([
    [undefined, 300_000], ["", 300_000], ["oops", 300_000], ["9999", 300_000],
    ["10000", 10_000], ["10000.5", 300_000], ["1800000", 1_800_000], ["1800001", 300_000],
  ])("applies the image timeout default and bounds (%s)", async (value, expected) => {
    vi.stubEnv("COMICPEDIA_IMAGE_TIMEOUT_MS", value);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(new AbortController().signal);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
    await forwardImageGenerationRequest({ targetUrl });
    expect(timeout).toHaveBeenCalledWith(expected);
  });

  it("reports a timeout while reading the response body after headers", async () => {
    vi.stubEnv("COMICPEDIA_IMAGE_TIMEOUT_MS", "10000");
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    vi.stubGlobal("fetch", vi.fn(async (_url, options: RequestInit) => {
      const stream = new ReadableStream({
        start(controller) {
          options.signal?.addEventListener("abort", () => controller.error(options.signal?.reason), { once: true });
        },
        pull() {
          deadline.abort(new DOMException(privateUrl, "TimeoutError"));
        },
      });
      return new Response(stream, { headers: { "Content-Type": "application/json" } });
    }));
    await expect(forwardImageGenerationRequest({ targetUrl })).rejects.toMatchObject({
      status: 504,
      message: "图片生成超时（10 秒），请检查模型负载或降低并发后重试",
    });
  });

  it("cancels redirect bodies and validates each download URL before following it", async () => {
    const cancel = vi.fn();
    const startUrl = "https://cdn.example.com/start";
    const fetchMock = vi.fn().mockImplementation(async () => new Response(new ReadableStream({ cancel }), {
      status: 302,
      headers: { location: "http://169.254.169.254/image" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(downloadProviderImage(startUrl)).resolves.toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([startUrl, startUrl]);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(startUrl, expect.objectContaining({ redirect: "manual" }));
  });

  it.each([undefined, "1"])("cancels oversized download streams with Content-Length %s", async (contentLength) => {
    const cancel = vi.fn();
    let pulls = 0;
    const limit = 20 * 1024 * 1024;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array(pulls === 1 ? limit : 1));
      },
      cancel,
    }, { highWaterMark: 0 });
    const response = new Response(stream, {
      headers: contentLength ? { "Content-Length": contentLength } : {},
    });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);

    await expect(downloadProviderImage("https://cdn.example.com/image.png")).rejects.toMatchObject({ status: 413 });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(pulls).toBe(2);
    expect(cancel).toHaveBeenCalledOnce();
    expect(stream.locked).toBe(false);
  });

  it("preserves the download timeout while reading a streamed body", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(new ReadableStream({
        pull(controller) { controller.error(new DOMException("deadline expired", "TimeoutError")); },
      })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(downloadProviderImage("https://cdn.example.com/image.png")).rejects.toMatchObject({ status: 504 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("preserves safe local and CDN redirects, including relative paths", async () => {
    const localUrl = "http://127.0.0.1:8080/result";
    const cdnUrl = "https://cdn.example.com/images/result.png?signature=abc";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "/signed" } }))
      .mockResolvedValueOnce(new Response(null, { status: 307, headers: { location: cdnUrl } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/png" } }));
    vi.stubGlobal("fetch", fetchMock);

    const { POST } = await import("@/app/api/proxy-image/route");
    const response = await POST(new NextRequest("http://localhost:3000/api/proxy-image", {
      method: "POST",
      body: JSON.stringify({ url: localUrl }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([localUrl, "http://127.0.0.1:8080/signed", cdnUrl]);
    for (const [, options] of fetchMock.mock.calls) expect(options.headers).not.toHaveProperty("Authorization");
  });
});
