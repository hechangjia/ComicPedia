import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { GenerateTask, UserAPIConfigV2 } from "../src/lib/types";

const PANEL_PNGS = [
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGN4aWICRwzEcQAvQhURg5NSPwAAAABJRU5ErkJggg==",
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGPQvRQBRwzEcQArAhVx2tS5XwAAAABJRU5ErkJggg==",
];
const panels = [
  { id: 1, scene: "英雄站在桥边", dialogue: "风起了。", action: "standing by a bridge", shot: "wide shot" },
  { id: 2, scene: "英雄走入城门", dialogue: "我们出发。", action: "entering a city gate", shot: "close-up" },
];
const characterDescription = "[Hero: young Chinese traveler, dark hair, blue robe]";
const script = JSON.stringify({
  title: "离线测试小说",
  characterDescription,
  style: "manga",
  panels: panels.map(({ id, scene, dialogue, action, shot }) => ({
    id, scene, dialogue,
    imagePrompt: `${characterDescription} ${action}, ${shot}, detailed stone architecture and soft evening light, full color manga, no visible text`,
  })),
});
const visionScore = JSON.stringify({
  textImageAlignment: 9, styleAdherence: 9, artifactScore: 9, compositionQuality: 9, issues: [],
});

function json(response: ServerResponse, body: unknown, status = 200) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

interface ModelRequest {
  model?: string;
  stream?: boolean;
  messages?: Array<{ content?: string | Array<{ type: string }> }>;
  prompt?: string;
}

async function readBody(request: IncomingMessage): Promise<ModelRequest> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

interface Provider {
  imageRequests: number[];
  imagePrompts: string[];
  streams: number;
  visualChecks: number;
  failSecondImage: boolean;
  failScript: boolean;
}

const test = base.extend<{ provider: Provider }>({
  provider: async ({ request }, provide) => {
    const provider: Provider = {
      imageRequests: [], imagePrompts: [], streams: 0, visualChecks: 0, failSecondImage: false, failScript: false,
    };
    const server = createServer(async (incoming, response) => {
      if (incoming.method !== "POST") {
        return json(response, { error: "Unknown offline endpoint" }, 404);
      }
      const body = await readBody(incoming);
      if (incoming.url === "/v1/chat/completions") {
        const hasImage = body.messages?.some(({ content }) =>
          Array.isArray(content) && content.some((part) => part.type === "image_url"));
        if (hasImage) {
          provider.visualChecks++;
          return json(response, { choices: [{ message: { content: visionScore } }] });
        }
        if (body.stream) provider.streams++;
        if (provider.failScript) {
          if (!body.stream) return json(response, { choices: [{ message: { content: "Invalid comic script" } }] });
          return json(response, { error: "Offline streaming error" }, 503);
        }
        if (!body.stream) return json(response, { choices: [{ message: { content: script } }] });
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        const midpoint = Math.floor(script.length / 2);
        for (const content of [script.slice(0, midpoint), script.slice(midpoint)]) {
          response.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
        }
        return response.end("data: [DONE]\n\n");
      }
      if (incoming.url === "/v1/images/generations") {
        const index = panels.findIndex(({ action }) => body.prompt?.includes(action));
        provider.imageRequests.push(index);
        provider.imagePrompts.push(body.prompt ?? "");
        if (index === 1 && provider.failSecondImage) {
          return json(response, { error: "Offline image service unavailable" }, 503);
        }
        return json(response, { data: [{ b64_json: PANEL_PNGS[index] ?? PANEL_PNGS[0] }] });
      }
      return json(response, { error: "Unknown offline endpoint" }, 404);
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Offline model server has no TCP address");

    try {
      const configResponse = await request.get("/api/config");
      expect(configResponse.ok()).toBeTruthy();
      const config: UserAPIConfigV2 = await configResponse.json();
      const connection = { provider: "custom" as const, apiUrl: `http://127.0.0.1:${address.port}`, apiKey: "" };
      const llm = { ...connection, id: randomUUID(), name: "Offline LLM", model: "offline-text", protocolType: "openai-compatible" as const };
      const image = { ...connection, id: randomUUID(), name: "Offline Image", model: "offline-image", size: "1x1", endpointType: "images" as const };
      const saved = {
        ...config,
        llmConfigs: [...config.llmConfigs, llm],
        imageConfigs: [...config.imageConfigs, image],
        activeLLMId: llm.id,
        activeImageId: image.id,
        activeVLMId: null,
      };
      const put = await request.put("/api/config", { headers: { "if-match": configResponse.headers().etag }, data: saved });
      expect(put.ok()).toBeTruthy();

      try {
        await provide(provider);
      } finally {
        const current = await request.get("/api/config");
        const restored = await request.put("/api/config", { headers: { "if-match": current.headers().etag }, data: config });
        expect(restored.ok()).toBeTruthy();
      }
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  },
});

test.setTimeout(90_000);

async function createNovel(page: Page): Promise<string> {
  await page.goto("/create?mode=novel");
  await page.getByPlaceholder(/粘贴小说中的精彩片段/).fill("英雄走过桥边，进入城门。");
  await page.getByPlaceholder("自定义").fill("2");
  await page.getByLabel("生成预设").selectOption("one-click-full");
  await page.getByRole("button", { name: "生成小说场景漫画" }).click();
  await expect(page).toHaveURL(/\/result\/[^/]+$/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

async function readTask(request: APIRequestContext, id: string): Promise<GenerateTask> {
  const response = await request.get(`/api/tasks/${id}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function waitForTask(request: APIRequestContext, id: string, status: GenerateTask["status"]) {
  await expect.poll(async () => (await readTask(request, id)).status, { timeout: 30_000 }).toBe(status);
  return readTask(request, id);
}

async function expectPersistedImages(page: Page) {
  await page.reload();
  for (const { scene } of panels) {
    const image = page.getByRole("img", { name: scene, exact: true });
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("src", /^\/api\/images\//);
    await image.evaluate((element: HTMLImageElement) => element.decode());
  }
}

test("creates a two-panel novel, previews publication files and exports playable WebM", async ({ page, request, provider }) => {
  const id = await createNovel(page);
  const task = await waitForTask(request, id, "completed");
  expect(provider.streams).toBe(1);
  expect(provider.imageRequests.toSorted()).toEqual([0, 1]);
  expect(provider.visualChecks).toBe(2);
  expect(task.panelReview).toMatchObject([
    { panelIndex: 0, score: 9, status: "reviewed" },
    { panelIndex: 1, score: 9, status: "reviewed" },
  ]);
  await expectPersistedImages(page);

  for (const [menuItem, previewName] of [
    ["合成大图", "整图实际排版预览"],
    ["PDF 导出", "PDF 第一页实际排版预览"],
  ]) {
    await page.getByRole("button", { name: "下载", exact: true }).click();
    await page.getByText(menuItem, { exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "生成预览" }).click();
    const preview = dialog.getByRole("img", { name: previewName, exact: true });
    await expect(preview).toBeVisible({ timeout: 15_000 });
    await preview.evaluate((image: HTMLImageElement) => image.decode());
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  }
  expect(provider.imageRequests.toSorted()).toEqual([0, 1]);

  // The completed result exposes AnimationPedia in simple mode as well.
  await page.getByRole("button", { name: "动画", exact: true }).click();
  const workbench = page.getByRole("region", { name: "AnimationPedia", exact: true });
  const animationCanvas = workbench.getByRole("img", { name: "动画画布预览", exact: true });
  await expect(animationCanvas).toBeVisible();
  await workbench.getByLabel("画幅").selectOption("9:16");
  await expect(animationCanvas).toHaveAttribute("width", "720");
  await expect(animationCanvas).toHaveAttribute("height", "1280");
  await workbench.getByLabel("每格时长").selectOption("1");
  await workbench.getByLabel("转场").selectOption("cut");
  await workbench.getByLabel("显示字幕").uncheck();

  const seek = workbench.getByRole("slider", { name: "动画进度" });
  await workbench.getByRole("button", { name: "下一格", exact: true }).click();
  await expect(seek).toHaveValue("1000");
  await seek.press("Home");
  await expect(seek).toHaveValue("0");
  await workbench.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(0);
  await workbench.getByRole("button", { name: "暂停", exact: true }).click();

  const exportButton = workbench.getByRole("button", { name: "导出 WebM", exact: true });
  await exportButton.click();
  await workbench.getByRole("button", { name: "取消导出", exact: true }).click();
  await expect(workbench.getByRole("status")).toHaveText("已取消导出。");

  const [download] = await Promise.all([page.waitForEvent("download"), exportButton.click()]);
  expect(download.suggestedFilename()).toMatch(/\.webm$/);
  const recorded = await readFile(await download.path());
  const videoPath = "/animation-download-check.webm";
  await page.route(`**${videoPath}`, (route) => route.fulfill({ contentType: "video/webm", body: recorded }));
  const playback = await page.evaluate(async (videoPath) => {
    const video = document.createElement("video");
    video.muted = true;
    video.src = videoPath;
    const pixels = document.createElement("canvas");
    pixels.width = pixels.height = 1;
    const sample = pixels.getContext("2d")!;
    const colors: string[] = [];
    return await new Promise<{ dimensions: number[]; colors: string[] }>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Downloaded animation did not play through")), 8000);
      let frameRequest = 0;
      const sampleFrame = () => {
        sample.drawImage(video, video.videoWidth / 2, video.videoHeight / 2, 1, 1, 0, 0, 1, 1);
        const [red, green] = sample.getImageData(0, 0, 1, 1).data;
        const color = red > 150 && red > green * 2 ? "red" : green > 150 && green > red * 2 ? "green" : "unknown";
        if (colors.at(-1) !== color) colors.push(color);
        frameRequest = video.requestVideoFrameCallback(sampleFrame);
      };
      video.addEventListener("ended", () => {
        clearTimeout(timeout);
        video.cancelVideoFrameCallback(frameRequest);
        resolve({ dimensions: [video.videoWidth, video.videoHeight], colors });
      }, { once: true });
      frameRequest = video.requestVideoFrameCallback(sampleFrame);
      void video.play().catch(reject);
    });
  }, videoPath);
  expect(playback).toEqual({ dimensions: [720, 1280], colors: ["red", "green"] });
});

test("retries only the failed second panel and keeps the first panel file", async ({ page, request, provider }) => {
  provider.failSecondImage = true;
  const id = await createNovel(page);
  const failed = await waitForTask(request, id, "image_queue_paused");
  const firstImageUrl = failed.script?.panels[0]?.imageUrl;
  expect(firstImageUrl).toMatch(/^\/api\/images\//);
  expect(provider.imageRequests.toSorted()).toEqual([0, 1]);

  provider.failSecondImage = false;
  const retry = page.getByRole("button", { name: "重试失败面板", exact: true });
  await expect(retry).toHaveCount(1);
  const [action] = await Promise.all([
    page.waitForResponse((response) =>
      new URL(response.url()).pathname === `/api/tasks/${id}/actions`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "retry_failed_images"),
    retry.click(),
  ]);
  expect(action.status()).toBe(202);
  expect(await action.json()).toMatchObject({ retriedPanelIndices: [1] });

  const completed = await waitForTask(request, id, "completed");
  expect(completed.script?.panels[0]?.imageUrl).toBe(firstImageUrl);
  await expectPersistedImages(page);
  await expect(page.getByRole("img", { name: panels[0].scene, exact: true })).toHaveAttribute("src", firstImageUrl!);
  expect(provider.imageRequests.toSorted()).toEqual([0, 1, 1]);
});

test("restarts a failed script from the result page", async ({ page, request, provider }) => {
  provider.failScript = true;
  const id = await createNovel(page);
  const failed = await waitForTask(request, id, "failed");
  expect(failed.canRetryScript).toBe(true);
  expect(provider.imageRequests).toHaveLength(0);

  provider.failScript = false;
  const [action] = await Promise.all([
    page.waitForResponse((response) =>
      new URL(response.url()).pathname === `/api/tasks/${id}/actions`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "retry_script"),
    page.getByRole("button", { name: "重新生成分镜", exact: true }).click(),
  ]);
  expect(action.status()).toBe(202);
  await waitForTask(request, id, "completed");
  await expectPersistedImages(page);
  expect(provider.streams).toBeGreaterThan(1);
  expect(provider.imageRequests.toSorted()).toEqual([0, 1]);
});

test("persists supporting style selection and sends both style cues to image generation", async ({ page, request, provider }) => {
  await page.goto("/create?mode=novel");
  await page.getByRole("button", { name: "历史 朝代更迭，人物命运", exact: true }).click();
  await page.getByRole("button", { name: "✨ 推荐", exact: true }).click();
  await page.getByRole("button", { name: /连环画/ }).click();
  await page.getByRole("button", { name: "辅助搭配" }).click();
  await page.getByRole("button", { name: /水墨风格/ }).last().click();
  await page.getByPlaceholder(/粘贴小说中的精彩片段/).fill("英雄走过桥边，进入城门。");
  await page.getByPlaceholder("自定义").fill("2");
  await page.getByLabel("生成预设").selectOption("one-click-full");
  await page.getByRole("button", { name: "生成小说场景漫画" }).click();
  await expect(page).toHaveURL(/\/result\/[^/]+$/, { timeout: 15_000 });
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const task = await waitForTask(request, id, "completed");
  expect(task.script).toMatchObject({ style: "lianhuanhua", companionStyle: "inkwash", stylePairingMode: "supporting" });
  expect(provider.imagePrompts).toHaveLength(2);
  expect(provider.imagePrompts.every((prompt) => /lianhuanhua/i.test(prompt))).toBe(true);
  expect(provider.imagePrompts.every((prompt) => /misty ink gradients and generous negative space/i.test(prompt))).toBe(true);
  await page.reload();
  await expect(page.getByRole("img", { name: panels[0].scene, exact: true })).toBeVisible();
  expect((await readTask(request, id)).script).toMatchObject({ style: "lianhuanhua", companionStyle: "inkwash" });
});

test("sends contrast style only to the narrative middle panel", async ({ page, request, provider }) => {
  await page.goto("/create?mode=novel");
  await page.getByRole("button", { name: "历史 朝代更迭，人物命运", exact: true }).click();
  await page.getByRole("button", { name: "✨ 推荐", exact: true }).click();
  await page.getByRole("button", { name: /连环画/ }).click();
  await page.getByRole("button", { name: "对比搭配" }).click();
  await page.getByRole("button", { name: /水墨风格/ }).last().click();
  await page.getByPlaceholder(/粘贴小说中的精彩片段/).fill("英雄走过桥边，进入城门。");
  await page.getByPlaceholder("自定义").fill("2");
  await page.getByLabel("生成预设").selectOption("one-click-full");
  await page.getByRole("button", { name: "生成小说场景漫画" }).click();
  await expect(page).toHaveURL(/\/result\/[^/]+$/, { timeout: 15_000 });
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const task = await waitForTask(request, id, "completed");
  expect(task.script).toMatchObject({ stylePairingMode: "contrast", companionStyle: "inkwash" });
  expect(provider.imagePrompts).toHaveLength(2);
  const firstPrompt = provider.imagePrompts.find((prompt) => prompt.includes(panels[0].action));
  const middlePrompt = provider.imagePrompts.find((prompt) => prompt.includes(panels[1].action));
  expect(firstPrompt).toMatch(/lianhuanhua/i);
  expect(firstPrompt).not.toMatch(/ink wash|inkwash/i);
  expect(middlePrompt).toMatch(/ink wash|inkwash/i);
  expect(middlePrompt).not.toMatch(/lianhuanhua/i);
});
