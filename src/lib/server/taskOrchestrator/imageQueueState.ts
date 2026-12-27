import type { GenerateTask, TaskJobRecord } from "@/lib/types";

export function latestPanelImageJobs(jobs: TaskJobRecord[]): TaskJobRecord[] {
  const latest = new Map<number, TaskJobRecord>();
  for (const job of jobs) {
    if (job.kind !== "panel_image" || typeof job.panelIndex !== "number") continue;
    const current = latest.get(job.panelIndex);
    if (!current || current.updatedAt.localeCompare(job.updatedAt) <= 0) latest.set(job.panelIndex, job);
  }
  return [...latest.values()];
}

export function imageQueueProgress(task: GenerateTask, status: GenerateTask["status"]): number {
  const panels = task.script?.panels ?? [];
  if (!panels.length) return task.progress;
  const completed = panels.filter((panel) => panel.status === "completed").length;
  if (completed === panels.length && status === "completed") return 100;
  return Math.min(99, 30 + Math.floor((completed / panels.length) * 70));
}
