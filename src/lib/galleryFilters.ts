import type { ContentType, GenerateTask } from "@/lib/types";

export function matchesGalleryContentType(task: Pick<GenerateTask, "contentType" | "generationConfig">, filter: "all" | ContentType): boolean {
  if (filter === "all") return true;
  return (task.contentType ?? task.generationConfig?.contentType) === filter;
}
