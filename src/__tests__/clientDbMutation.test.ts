import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Series } from "@/lib/series";

const fetchMock = vi.fn();
const idb = {
  put: vi.fn(),
  get: vi.fn(),
  delete: vi.fn(),
  clear: vi.fn(),
  getAllFromIndex: vi.fn(),
};
const invalidateTasks = vi.fn();
const invalidateTaskSummaries = vi.fn();
const evictTask = vi.fn();
const taskStore = { tasks: { "task-1": { id: "task-1" } }, evictTask };

vi.mock("idb", () => ({ openDB: vi.fn(async () => idb) }));
vi.mock("@/stores/listCache", () => ({
  useListCache: { getState: () => ({ invalidateTasks, invalidateTaskSummaries }) },
}));
vi.mock("@/stores/taskStore", () => ({
  useTaskStore: { getState: () => taskStore },
}));

describe("client task mutation authority", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset();
    idb.put.mockReset();
    idb.get.mockReset();
    idb.delete.mockReset();
    idb.clear.mockReset();
    invalidateTasks.mockReset();
    invalidateTaskSummaries.mockReset();
    evictTask.mockReset();
    globalThis.fetch = fetchMock as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("sends the explicit all=true deletion contract and only clears local state after success", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    const { clearAllComics } = await import("@/lib/client/db");

    await clearAllComics();

    expect(fetchMock).toHaveBeenCalledWith("/api/tasks", expect.objectContaining({
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    }));
    expect(idb.clear).toHaveBeenCalledWith("comics");
    expect(invalidateTasks).toHaveBeenCalledOnce();
    expect(invalidateTaskSummaries).toHaveBeenCalledOnce();
  });

  it("keeps the cache intact when a deletion request fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: "temporary" }) });
    const { deleteComic } = await import("@/lib/client/db");

    await expect(deleteComic("task-1")).rejects.toThrow("temporary");
    expect(idb.delete).not.toHaveBeenCalled();
    expect(evictTask).not.toHaveBeenCalled();
  });

  it("removes a stale cache entry after a definitive task 404", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: "任务不存在" }) });
    idb.delete.mockResolvedValue(undefined);
    const { getTask } = await import("@/lib/client/db");

    await expect(getTask("missing")).resolves.toBeUndefined();
    expect(idb.delete).toHaveBeenCalledWith("comics", "missing");
  });

  it("keeps a locally cached series while surfacing server save failures", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: "temporary" }) });
    const { saveSeries } = await import("@/lib/client/db");
    const series = {
      id: "series-1",
      title: "Test series",
      description: "",
      contentType: "science",
      style: "flat",
      episodes: [],
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    } as Series;

    await expect(saveSeries(series)).rejects.toThrow("temporary");
    expect(idb.put).toHaveBeenCalledWith("series", series);
  });
});
