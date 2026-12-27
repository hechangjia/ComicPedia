import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  getTaskByIdMock,
  enqueuePanelImageJobsMock,
  retryFailedImageJobsMock,
  approveTaskCalibrationMock,
  startDeepReviewMock,
  pauseTaskJobsMock,
  reconcileTaskJobsMock,
  resumeTaskJobsMock,
  enqueueImageQueueMock,
  enqueueDeepReviewMock,
} = vi.hoisted(() => ({
  getTaskByIdMock: vi.fn(),
  enqueuePanelImageJobsMock: vi.fn(),
  retryFailedImageJobsMock: vi.fn(),
  approveTaskCalibrationMock: vi.fn(),
  startDeepReviewMock: vi.fn(),
  pauseTaskJobsMock: vi.fn(),
  reconcileTaskJobsMock: vi.fn(),
  resumeTaskJobsMock: vi.fn(),
  enqueueImageQueueMock: vi.fn(),
  enqueueDeepReviewMock: vi.fn(),
}));

vi.mock("@/lib/server/db", () => ({
  getTaskById: getTaskByIdMock,
}));

vi.mock("@/lib/server/taskOrchestrator/imageRunner", () => ({
  enqueuePanelImageJobs: enqueuePanelImageJobsMock,
  retryFailedImageJobs: retryFailedImageJobsMock,
  approveTaskCalibration: approveTaskCalibrationMock,
}));

vi.mock("@/lib/server/taskOrchestrator/deepReviewRunner", () => ({
  startDeepReview: startDeepReviewMock,
}));

vi.mock("@/lib/server/taskOrchestrator/reconcile", () => ({
  pauseTaskJobs: pauseTaskJobsMock,
  reconcileTaskJobs: reconcileTaskJobsMock,
  resumeTaskJobs: resumeTaskJobsMock,
}));

vi.mock("@/lib/server/taskOrchestrator/runtime", () => ({
  getTaskRuntime: vi.fn(() => ({
    enqueueImageQueue: enqueueImageQueueMock,
    enqueueDeepReview: enqueueDeepReviewMock,
  })),
}));

describe("/api/tasks/[id]/actions POST", () => {
  beforeEach(() => {
    vi.resetModules();
    getTaskByIdMock.mockReset();
    enqueuePanelImageJobsMock.mockReset();
    retryFailedImageJobsMock.mockReset();
    approveTaskCalibrationMock.mockReset();
    startDeepReviewMock.mockReset();
    pauseTaskJobsMock.mockReset();
    reconcileTaskJobsMock.mockReset();
    resumeTaskJobsMock.mockReset();
    enqueueImageQueueMock.mockReset();
    enqueueDeepReviewMock.mockReset();
  });

  it("retries failed images and starts runtime", async () => {
    const task = { id: "task-actions", status: "image_queue_paused", progress: 30, script: { title: "x", topic: "x", style: "flat", panels: [{ id: 1, status: "pending" }] }, createdAt: new Date(), updatedAt: new Date() };
    getTaskByIdMock.mockReturnValue(task);
    retryFailedImageJobsMock.mockReturnValue({ task, retriedPanelIndices: [0] });
    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const response = await POST(new NextRequest("http://localhost/api", { method: "POST", body: JSON.stringify({ action: "retry_failed_images", imageConfigId: "img-1" }) }), { params: Promise.resolve({ id: task.id }) });
    expect(response.status).toBe(202);
    expect(retryFailedImageJobsMock).toHaveBeenCalledWith(task.id, expect.objectContaining({ imageConfigId: "img-1" }));
    expect(enqueueImageQueueMock).toHaveBeenCalledWith(task.id, expect.anything());
  });

  it("does not start runtime for an empty retry", async () => {
    const task = { id: "task-actions", status: "script_ready", progress: 30, script: { title: "x", topic: "x", style: "flat", panels: [] }, createdAt: new Date(), updatedAt: new Date() };
    getTaskByIdMock.mockReturnValue(task);
    retryFailedImageJobsMock.mockReturnValue(null);
    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const response = await POST(new NextRequest("http://localhost/api", { method: "POST", body: JSON.stringify({ action: "retry_failed_images" }) }), { params: Promise.resolve({ id: task.id }) });
    expect(response.status).toBe(202);
    expect(enqueueImageQueueMock).not.toHaveBeenCalled();
  });

  it("hides unexpected retry errors", async () => {
    getTaskByIdMock.mockReturnValue({ id: "task-actions", status: "failed", script: { panels: [] } });
    retryFailedImageJobsMock.mockImplementation(() => { throw new Error("secret endpoint and key"); });
    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const response = await POST(new NextRequest("http://localhost/api", { method: "POST", body: JSON.stringify({ action: "retry_failed_images" }) }), { params: Promise.resolve({ id: "task-actions" }) });
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "任务操作失败" });
  });

  it("enqueues selected panel jobs and starts the image runtime", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "script_ready",
      progress: 30,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "pending" },
          { id: 2, scene: "Scene 2", dialogue: "Dialogue 2", imagePrompt: "Prompt 2", status: "pending" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    enqueuePanelImageJobsMock.mockResolvedValue({
      enqueuedPanelIndices: [1],
      queueSummary: {
        queued: 1,
        running: 0,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 0,
        calibrationPending: 0,
      },
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({
        action: "queue_panel_images",
        panelIndices: [1],
        imageConfig: {
          apiUrl: "http://127.0.0.1:8188",
          endpointType: "comfyui",
          comfyuiWorkflow: "{\"1\":{\"class_type\":\"CLIPTextEncode\",\"inputs\":{\"text\":\"old prompt\"}}}",
        },
      }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(enqueuePanelImageJobsMock).toHaveBeenCalledWith("task-actions", expect.objectContaining({
      panelIndices: [1],
      imageConfigId: undefined,
      imageConfig: expect.objectContaining({
        apiUrl: "http://127.0.0.1:8188",
        endpointType: "comfyui",
      }),
    }));
    expect(enqueueImageQueueMock).toHaveBeenCalledWith("task-actions");
    expect(body).toEqual(expect.objectContaining({
      success: true,
      enqueuedPanelIndices: [1],
      queueSummary: expect.objectContaining({ queued: 1 }),
    }));
  });

  it("passes through an explicit imageConfigId for durable queue replay", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "script_ready",
      progress: 30,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "pending" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    enqueuePanelImageJobsMock.mockResolvedValue({
      enqueuedPanelIndices: [0],
      queueSummary: {
        queued: 1,
        running: 0,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 0,
        calibrationPending: 0,
      },
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({
        action: "queue_panel_images",
        panelIndices: [0],
        imageConfigId: "img-remote-1",
        imageConfig: {
          apiUrl: "https://remote.example.com/v1",
          apiKey: "remote-secret",
          endpointType: "images",
          model: "gpt-image-1",
          size: "1024x1024",
        },
      }),
    });

    await POST(request, { params: Promise.resolve({ id: "task-actions" }) });

    expect(enqueuePanelImageJobsMock).toHaveBeenCalledWith("task-actions", expect.objectContaining({
      imageConfigId: "img-remote-1",
    }));
  });

  it("returns 400 for queue validation errors instead of a generic 500", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "script_ready",
      progress: 30,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "pending" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    enqueuePanelImageJobsMock.mockRejectedValue(new Error("缺少可重放的图片配置，请重新选择有效的图片模型配置后再试"));

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({
        action: "queue_panel_images",
        panelIndices: [0],
        imageConfig: {
          apiUrl: "https://remote.example.com/v1",
          endpointType: "images",
          model: "gpt-image-1",
          size: "1024x1024",
        },
      }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "缺少可重放的图片配置，请重新选择有效的图片模型配置后再试",
    });
  });

  it("resumes paused deep review jobs through the server runtime", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "deep_review_paused",
      progress: 90,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "completed" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    resumeTaskJobsMock.mockResolvedValue({
      id: "task-actions",
      status: "deep_review_running",
      progress: 90,
      queueSummary: {
        queued: 1,
        running: 0,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 0,
        calibrationPending: 0,
      },
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "completed" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({ action: "resume" }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(resumeTaskJobsMock).toHaveBeenCalledWith("task-actions");
    expect(enqueueDeepReviewMock).toHaveBeenCalledWith("task-actions");
    expect(enqueueImageQueueMock).not.toHaveBeenCalled();
    expect(body).toEqual(expect.objectContaining({
      success: true,
      queueSummary: expect.objectContaining({ queued: 1 }),
      task: expect.objectContaining({ status: "deep_review_running" }),
    }));
  });

  it("serializes action task payloads with stateAuthority and without server-only fields", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "deep_review_paused",
      progress: 90,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "completed" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    resumeTaskJobsMock.mockResolvedValue({
      id: "task-actions",
      status: "deep_review_running",
      progress: 90,
      queueSummary: {
        queued: 1,
        running: 0,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 0,
        calibrationPending: 0,
      },
      requestSnapshot: { llmConfig: { apiKey: "secret" } },
      serverScriptReplay: { llm: { fallback: { model: "gpt-4o" } } },
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          {
            id: 1,
            scene: "Scene 1",
            dialogue: "Dialogue 1",
            imagePrompt: "Prompt 1",
            imageUrl: "file://panel-1",
            status: "completed",
          },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({ action: "resume" }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(body.task).toMatchObject({
      id: "task-actions",
      status: "deep_review_running",
      stateAuthority: "server_durable",
    });
    expect(body.task.script.panels[0].imageUrl).toBe("/api/images/panel-1");
    expect(body.task).not.toHaveProperty("requestSnapshot");
    expect(body.task).not.toHaveProperty("serverScriptReplay");
  });

  it("does not enqueue the image runtime when resume returns a non-image durable state", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "image_queue_paused",
      progress: 60,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [{ id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "completed" }],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    resumeTaskJobsMock.mockResolvedValue({
      id: "task-actions",
      status: "script_ready",
      progress: 60,
      queueSummary: {
        queued: 0,
        running: 0,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 1,
        calibrationPending: 0,
      },
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({ action: "resume" }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(resumeTaskJobsMock).toHaveBeenCalledWith("task-actions");
    expect(enqueueImageQueueMock).not.toHaveBeenCalled();
    expect(enqueueDeepReviewMock).not.toHaveBeenCalled();
    expect(body).toEqual(expect.objectContaining({
      success: true,
      task: expect.objectContaining({ status: "script_ready" }),
    }));
  });

  it("requeues the image runtime when reconcile keeps a ComfyUI job in running state", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "image_queue_running",
      progress: 65,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "generating" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    reconcileTaskJobsMock.mockResolvedValue({
      id: "task-actions",
      status: "image_queue_running",
      progress: 65,
      queueSummary: {
        queued: 0,
        running: 1,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 0,
        calibrationPending: 0,
      },
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "generating" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({ action: "reconcile" }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(reconcileTaskJobsMock).toHaveBeenCalledWith("task-actions");
    expect(enqueueImageQueueMock).toHaveBeenCalledWith("task-actions");
    expect(enqueueDeepReviewMock).not.toHaveBeenCalled();
    expect(body).toEqual(expect.objectContaining({
      success: true,
      task: expect.objectContaining({ status: "image_queue_running" }),
    }));
  });

  it("does not enqueue runtimes when reconcile returns a non-image durable state", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "image_queue_paused",
      progress: 60,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [{ id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", status: "completed" }],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    reconcileTaskJobsMock.mockResolvedValue({
      id: "task-actions",
      status: "script_ready",
      progress: 60,
      queueSummary: {
        queued: 0,
        running: 0,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 1,
        calibrationPending: 0,
      },
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({ action: "reconcile" }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(reconcileTaskJobsMock).toHaveBeenCalledWith("task-actions");
    expect(enqueueImageQueueMock).not.toHaveBeenCalled();
    expect(enqueueDeepReviewMock).not.toHaveBeenCalled();
    expect(body).toEqual(expect.objectContaining({
      success: true,
      task: expect.objectContaining({ status: "script_ready" }),
    }));
  });

  it("starts deep review through the action route and schedules the review runtime", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "completed",
      progress: 100,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", imageUrl: "file://panel-1", status: "completed" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });
    startDeepReviewMock.mockResolvedValue({
      id: "task-actions",
      status: "deep_review_running",
      progress: 100,
      queueSummary: {
        queued: 1,
        running: 0,
        paused: 0,
        failed: 0,
        attachFailed: 0,
        completed: 0,
        calibrationPending: 0,
      },
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", imageUrl: "file://panel-1", status: "completed" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({
        action: "start_deep_review",
        panelIndices: [0],
        vlmConfig: {
          apiUrl: "https://vlm.example.com/v1",
          apiKey: "secret",
          model: "gpt-4o-mini",
          provider: "openai-compatible",
        },
      }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(startDeepReviewMock).toHaveBeenCalledWith("task-actions", expect.objectContaining({
      panelIndices: [0],
      vlmConfig: expect.objectContaining({
        apiUrl: "https://vlm.example.com/v1",
        model: "gpt-4o-mini",
      }),
    }));
    expect(enqueueDeepReviewMock).toHaveBeenCalledWith("task-actions");
    expect(body).toEqual(expect.objectContaining({
      success: true,
      task: expect.objectContaining({ status: "deep_review_running" }),
    }));
  });

  it("returns 404 when the task does not exist", async () => {
    getTaskByIdMock.mockReturnValue(null);

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/missing/actions", {
      method: "POST",
      body: JSON.stringify({ action: "pause" }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "missing" }) });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "任务不存在" });
  });

  it("returns 400 when deep review is started without vlmConfig", async () => {
    getTaskByIdMock.mockReturnValue({
      id: "task-actions",
      status: "completed",
      progress: 100,
      script: {
        title: "Task Actions",
        topic: "Topic",
        style: "anime",
        panels: [
          { id: 1, scene: "Scene 1", dialogue: "Dialogue 1", imagePrompt: "Prompt 1", imageUrl: "file://panel-1", status: "completed" },
        ],
      },
      createdAt: new Date("2026-04-05T00:00:00.000Z"),
      updatedAt: new Date("2026-04-05T00:00:00.000Z"),
    });

    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST",
      body: JSON.stringify({ action: "start_deep_review" }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "缺少视觉评审配置" });
    expect(startDeepReviewMock).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON before reading the action", async () => {
    getTaskByIdMock.mockReturnValue({ id: "task-actions" });
    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const request = {
      json: vi.fn().mockRejectedValue(new Error("bad json")),
    } as unknown as NextRequest;

    const response = await POST(request, { params: Promise.resolve({ id: "task-actions" }) });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "请求体不是有效 JSON" });
    expect(enqueuePanelImageJobsMock).not.toHaveBeenCalled();
  });
  it("returns 409 for re-enqueue of an executing panel without starting another runtime", async () => {
    getTaskByIdMock.mockReturnValue({ id: "task-actions", script: { panels: [{ status: "generating" }] } });
    enqueuePanelImageJobsMock.mockRejectedValue(new Error("分镜 1 正在执行，请等待当前任务完成后再重绘"));
    const { POST } = await import("@/app/api/tasks/[id]/actions/route");
    const response = await POST(new NextRequest("http://localhost:3000/api/tasks/task-actions/actions", {
      method: "POST", body: JSON.stringify({ action: "queue_panel_images", panelIndices: [0] }),
    }), { params: Promise.resolve({ id: "task-actions" }) });
    expect(response.status).toBe(409);
    expect(enqueueImageQueueMock).not.toHaveBeenCalled();
  });

});
