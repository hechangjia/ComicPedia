import { NextRequest, NextResponse } from "next/server";
import { canRetryFailedScriptTask, getTaskById, upsertTask, deleteTask, patchTask } from "@/lib/server/db";
import { extractTaskImagesAsync, trashTaskImages } from "@/lib/server/imageExtractor";
import { buildTaskDetailResponse } from "@/lib/server/taskClientView";
import { getTaskRuntime } from "@/lib/server/taskOrchestrator/runtime";
import { listTaskJobsByTaskId } from "@/lib/server/taskOrchestrator/store";
import { isJsonObject, parseJsonObject, validateTaskSnapshot } from "@/lib/server/requestValidation";
import type { GenerateTask } from "@/lib/types";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** GET /api/tasks/[id] — 获取单个任务 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    getTaskRuntime();
    const { id } = await params;
    const task = getTaskById(id);
    if (!task) {
      return NextResponse.json({ error: "任务不存在" }, { status: 404 });
    }
    const {
      serverScriptReplay: _serverScriptReplay,
      requestSnapshot: _requestSnapshot,
      ...taskForClient
    } = task as GenerateTask & {
      serverScriptReplay?: unknown;
      requestSnapshot?: unknown;
    };
    const taskJobs = await listTaskJobsByTaskId(task.id);

    // withImages=base64 时还原为 base64（导出等场景），默认返回 /api/images/ URL
    const withImages = request.nextUrl.searchParams.get("withImages");
    const result = buildTaskDetailResponse(taskForClient, taskJobs, withImages, {
      canRetryScript: task.status === "failed" && canRetryFailedScriptTask(task.id),
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("[API /tasks/[id] GET]", error);
    return NextResponse.json(
      { error: "获取任务失败" },
      { status: 500 },
    );
  }
}

/** PUT /api/tasks/[id] — 更新任务 */
export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const parsedBody = await parseJsonObject(request);
    if ("error" in parsedBody) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }
    const body = parsedBody.body;
    if (!isJsonObject(body.task)) {
      return NextResponse.json({ error: "task 必须是 JSON 对象" }, { status: 400 });
    }
    const task = body.task as unknown as GenerateTask;

    if (!task || task.id !== id) {
      return NextResponse.json(
        { error: "task.id 与路由不匹配" },
        { status: 400 },
      );
    }
    const validationError = validateTaskSnapshot(task as unknown as Record<string, unknown>);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    const processed = await extractTaskImagesAsync(task);
    upsertTask(processed);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[API /tasks/[id] PUT]", error);
    return NextResponse.json(
      { error: "更新任务失败" },
      { status: 500 },
    );
  }
}

/** PATCH /api/tasks/[id] — 部分更新任务（tags, favorited） */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const parsedBody = await parseJsonObject(request);
    if ("error" in parsedBody) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }
    const body = parsedBody.body;
    const patch: { tags?: string[]; favorited?: boolean } = {};

    if (Array.isArray(body.tags)) {
      patch.tags = body.tags.filter((t: unknown) => typeof t === "string");
    }
    if (typeof body.favorited === "boolean") {
      patch.favorited = body.favorited;
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "无有效更新字段" }, { status: 400 });
    }

    const updated = patchTask(id, patch);
    if (!updated) {
      return NextResponse.json({ error: "任务不存在" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[API /tasks/[id] PATCH]", error);
    return NextResponse.json({ error: "更新任务失败" }, { status: 500 });
  }
}

/** DELETE /api/tasks/[id] — 删除任务（软删除，图片移到 .trash/） */
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    // 先读取完整数据用于 trash 记录
    const task = getTaskById(id);
    if (task) trashTaskImages(id, task);
    const existed = task ? deleteTask(id) : false;
    return NextResponse.json({ success: true, deleted: existed });
  } catch (error) {
    console.error("[API /tasks/[id] DELETE]", error);
    return NextResponse.json(
      { error: "删除任务失败" },
      { status: 500 },
    );
  }
}
