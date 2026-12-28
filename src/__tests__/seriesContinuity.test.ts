import { describe, expect, it } from "vitest";
import { resolveSeriesContinuity, previousCompletedEpisodes } from "@/lib/seriesContinuity";
import { createSeries, addEpisode } from "@/lib/series";
import type { GenerateTask } from "@/lib/types";

describe("series continuity", () => {
  it("uses only the latest completed prior episode and carries seed", async () => {
    let series = createSeries("中华上下五千年", "novel", "inkwash", "历史主线", "lianhuanhua", "supporting");
    series = addEpisode(series, "done", "第一集");
    series = addEpisode(series, "draft", "未完成集");
    series.episodes[0].status = "completed";
    series = addEpisode(series, "current", "第三集");
    const context = await resolveSeriesContinuity(series, "current", async (id) => id === "done" ? {
      id, status: "completed", progress: 100, createdAt: new Date(), updatedAt: new Date(),
      script: { title: "第一集", topic: "历史", style: "inkwash", panels: [{ scene: "军队抵达长安", dialogue: "将军：进城。" }] },
    } as GenerateTask : undefined);
    expect(context.seriesDescription).toBe("历史主线");
    expect(context.characterDescription).toBeUndefined();
    expect(context.previousRecap).toContain("军队抵达长安");
    expect(context.previousRecap).not.toContain("未完成集");
    expect(context.seed).toBe(series.seed);
  });
});

import { buildCharacterContext } from "@/lib/characterContext";

it("injects series continuity into the writing context without selected characters", async () => {
  const series = createSeries("History", "novel", "inkwash", "Series overview");
  const context = await resolveSeriesContinuity(series, "new", () => undefined);
  const prompt = buildCharacterContext([], [], context).text;
  expect(prompt).toContain("## STORY CONTINUITY");
  expect(prompt).toContain("Series overview");
  expect(prompt).toContain("Episode: #1");
});

it("excludes later, current, and unfinished episodes and bounds text without images", async () => {
  let series = createSeries("History", "novel", "inkwash", "a".repeat(2000));
  for (const id of ["previous", "current", "future", "unfinished"]) series = addEpisode(series, id, id);
  series.episodes[0].status = "completed";
  series.episodes[1].status = "completed";
  series.episodes[2].status = "completed";
  const loaded: string[] = [];
  const context = await resolveSeriesContinuity(series, "current", (id) => {
    loaded.push(id);
    return {
      id, status: "completed", progress: 100, createdAt: new Date(), updatedAt: new Date(),
      script: { title: id, topic: "history", style: "inkwash", panels: [{ id: 1, status: "completed", scene: "end".repeat(1000), dialogue: "said".repeat(1000), imagePrompt: "hidden", imageUrl: "data:image/png;base64,SECRET" }] },
    } as GenerateTask;
  });
  expect(loaded).toEqual(["previous"]);
  expect(context.previousRecap?.length).toBeLessThan(1000);
  expect(context.seriesDescription?.length).toBe(1000);
  expect(JSON.stringify(context)).not.toContain("SECRET");
  expect(JSON.stringify(context)).not.toContain("hidden");
});

it("does not treat all episodes as prior context when task has no reservation", () => {
  let series = createSeries("History", "novel", "inkwash", "overview");
  series = addEpisode(series, "later", "later");
  series.episodes[0].status = "completed";
  expect(previousCompletedEpisodes(series, "orphan")).toEqual([]);
});
