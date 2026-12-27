import { createHash } from "node:crypto";
import type { ComicScript, GenerateTask, TaskJobRecord } from "@/lib/types";
import { countRecoverableComfyJobs } from "./queueMeta";
import { summarizeTaskJobs } from "./store";
import { latestPanelImageJobs } from "./imageQueueState";
import { isReviewStatus } from "./queueState";

/** Full structured input identity. Local media bytes are verified by server vision I/O. */
export function reviewInputFingerprint(script: ComicScript): string {
  return createHash("sha256").update(JSON.stringify(script)).digest("hex");
}

export function syncReviewQueueState(
  task: GenerateTask,
  jobs: TaskJobRecord[],
): void {
  const imageJobs = latestPanelImageJobs(jobs);
  const reviews = summarizeTaskJobs(jobs.filter((job) => job.kind === "deep_review"));
  task.comfyuiRemotePendingCount = countRecoverableComfyJobs(imageJobs);
  if (reviews.queued || reviews.running || reviews.calibrationPending)
    task.status = "deep_review_running";
  else if (reviews.paused || reviews.failed || reviews.attachFailed)
    task.status = "deep_review_paused";
  else if (isReviewStatus(task.status)) {
    task.status = task.script?.panels.every(
      (panel) => panel.status === "completed",
    )
      ? "completed"
      : "script_ready";
  }
  task.queueSummary = isReviewStatus(task.status) || !imageJobs.length
    ? reviews
    : summarizeTaskJobs(imageJobs);
  if (
    !reviews.running &&
    !reviews.queued &&
    task.visualDiagnosisState === "running"
  ) {
    task.visualDiagnosisState = task.visualDiagnosisReport
      ? "succeeded"
      : "idle";
  }
}
