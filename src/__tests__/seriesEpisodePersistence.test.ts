import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  claimTaskScriptRun,
  createTaskInSeries,
  deleteTask,
  getSeriesById,
  getTaskById,
  listReplayableScriptTasks,
  mutateTaskQueueState,
  updateTaskForScriptRun,
  upsertSeries,
  upsertTask,
} from "@/lib/server/db";
import type { ServerScriptReplayPayload } from "@/lib/server/taskOrchestrator/replay";
import { createSeries } from "@/lib/series";
import type { GenerateTask } from "@/lib/types";

function newTask(): GenerateTask {
  return {
    id: randomUUID(),
    status: "created",
    progress: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("durable series episode association", () => {
  it("persists the replayable task and assigns consecutive episodes despite a retry", () => {
    const series = createSeries("Physics", "science", "flat");
    upsertSeries(series);
    const replayPayload: ServerScriptReplayPayload = {
      request: { topic: "Motion", contentType: "science", style: "flat", seriesId: series.id },
    };
    const first = { ...newTask(), serverScriptReplay: replayPayload };
    const second = newTask();

    expect(createTaskInSeries(first, series.id, "Motion\nTopic details")).toBe(true);
    expect(createTaskInSeries(first, series.id, "Retry title")).toBe(true);
    expect(createTaskInSeries(second, series.id, "Energy")).toBe(true);

    expect(getTaskById(first.id)).toMatchObject({ id: first.id, status: "created" });
    expect(getTaskById(second.id)).toMatchObject({ id: second.id, status: "created" });
    expect(listReplayableScriptTasks()).toContainEqual({
      taskId: first.id,
      status: "created",
      replayPayload,
    });
    expect(getSeriesById(series.id)?.episodes).toEqual([
      { taskId: first.id, title: "Motion", episodeNumber: 1, status: "draft" },
      { taskId: second.id, title: "Energy", episodeNumber: 2, status: "draft" },
    ]);
  });

  it("updates the reserved title after scripting and marks the same episode completed", () => {
    const series = createSeries("Physics", "science", "flat");
    upsertSeries(series);
    const task = newTask();
    expect(createTaskInSeries(task, series.id, "Motion")).toBe(true);

    const run = claimTaskScriptRun(task.id);
    expect(run).not.toBeNull();
    expect(updateTaskForScriptRun({
      ...run!.task,
      status: "script_ready",
      script: { title: "Objects in Motion", topic: "Motion", style: "flat", panels: [] },
      generationConfig: { seriesId: series.id },
    }, run!.runId)).toBe(true);
    expect(getSeriesById(series.id)?.episodes).toEqual([
      { taskId: task.id, title: "Objects in Motion", episodeNumber: 1, status: "draft" },
    ]);

    mutateTaskQueueState(task.id, (storedTask) => {
      storedTask.status = "completed";
      storedTask.progress = 100;
    });
    expect(getTaskById(task.id)?.status).toBe("completed");
    expect(getSeriesById(series.id)?.episodes).toEqual([
      { taskId: task.id, title: "Objects in Motion", episodeNumber: 1, status: "completed" },
    ]);
  });

  it("syncs a completed episode through a generic task upsert", () => {
    const series = createSeries("Physics", "science", "flat");
    upsertSeries(series);
    const task = newTask();
    expect(createTaskInSeries(task, series.id, "Motion")).toBe(true);
    upsertTask({
      ...task,
      status: "completed",
      progress: 100,
      generationConfig: { seriesId: series.id },
      script: { title: "Motion complete", topic: "Motion", style: "flat", panels: [{ id: 1, scene: "end", dialogue: "", imagePrompt: "", status: "completed" }] },
    });
    expect(getSeriesById(series.id)?.episodes[0]).toMatchObject({ title: "Motion complete", status: "completed" });
  });

  it("recreates a deleted task when its reserved episode is replayed", () => {
    const series = createSeries("Physics", "science", "flat");
    upsertSeries(series);
    const task = newTask();
    expect(createTaskInSeries(task, series.id, "Motion")).toBe(true);
    expect(deleteTask(task.id)).toBe(true);
    expect(getTaskById(task.id)).toBeNull();

    expect(createTaskInSeries(task, series.id, "Motion retry")).toBe(true);
    expect(getTaskById(task.id)).toMatchObject({ id: task.id, status: "created" });
    expect(getSeriesById(series.id)?.episodes).toEqual([
      { taskId: task.id, title: "Motion", episodeNumber: 1, status: "draft" },
    ]);
  });

  it("leaves no task behind when the series is missing", () => {
    const task = newTask();
    expect(createTaskInSeries(task, "missing-series", "Topic")).toBe(false);
    expect(getTaskById(task.id)).toBeNull();
  });
});

describe("series style pairing persistence", () => {
  it("round-trips companion style and pairing mode through SQLite", () => {
    const series = createSeries("中华上下五千年", "novel", "inkwash", "历史主线", "lianhuanhua", "supporting");
    upsertSeries(series);
    expect(getSeriesById(series.id)).toMatchObject({
      contentType: "novel",
      seed: series.seed,
      style: "inkwash",
      companionStyle: "lianhuanhua",
      stylePairingMode: "supporting",
    });
  });
});
