import { describe, expect, it } from "vitest";
import type { GenerateTask } from "@/lib/types";
import { matchesGalleryContentType } from "@/lib/galleryFilters";

const baseTask = {
  id: "task-1",
  status: "completed",
  progress: 100,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
} as GenerateTask;

describe("gallery content type filter", () => {
  it("matches explicit content type and rejects unrelated work", () => {
    expect(matchesGalleryContentType({ ...baseTask, contentType: "novel" }, "novel")).toBe(true);
    expect(matchesGalleryContentType({ ...baseTask, contentType: "novel" }, "science")).toBe(false);
    expect(matchesGalleryContentType({ ...baseTask, contentType: "novel" }, "all")).toBe(true);
  });

  it("reads content type from the persisted generation snapshot for older task shapes", () => {
    expect(matchesGalleryContentType({
      ...baseTask,
      generationConfig: { contentType: "poetry" },
    }, "poetry")).toBe(true);
  });
});
