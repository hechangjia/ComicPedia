import type { GenerateTask, TaskJobRecord, TaskQueueSummary } from "@/lib/types";
import { latestPanelImageJobs } from "./imageQueueState";
import { summarizeTaskJobs } from "./store";

export function isReviewStatus(status: GenerateTask["status"]): boolean {
  return status === "deep_review_running" || status === "deep_review_paused";
}

/** A completed review returns to the image summary, even when both kinds have history. */
export function summarizeCurrentQueue(
  status: GenerateTask["status"],
  jobs: TaskJobRecord[],
): TaskQueueSummary {
  if (isReviewStatus(status)) {
    return summarizeTaskJobs(jobs.filter((job) => job.kind === "deep_review"));
  }
  const images = latestPanelImageJobs(jobs);
  return summarizeTaskJobs(images.length ? images : jobs);
}
