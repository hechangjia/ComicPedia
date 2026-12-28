import type { GenerateTask } from "./types";
import type { Series } from "./series";

export interface SeriesContinuityContext {
  episodeNumber: number;
  seriesTitle: string;
  seriesDescription?: string;
  characterDescription?: string;
  previousRecap?: string;
  seed?: number;
}

const brief = (value: string | undefined, limit: number) => value?.replace(/\s+/g, " ").trim().slice(0, limit);

/** Select only a completed episode preceding this task in the series order. */
export function previousCompletedEpisodes(series: Series, taskId: string) {
  const current = series.episodes.findIndex((episode) => episode.taskId === taskId);
  // A missing reservation is ambiguous. Do not leak later episodes into the
  // current prompt when recovering an orphan task.
  if (current < 0) return [];
  const prior = series.episodes.slice(0, current);
  return prior.filter((episode) => episode.taskId !== taskId && episode.status === "completed").reverse();
}

export async function resolveSeriesContinuity(
  series: Series,
  taskId: string,
  getTask: (id: string) => Promise<GenerateTask | undefined> | GenerateTask | null | undefined,
): Promise<SeriesContinuityContext> {
  const current = series.episodes.find((episode) => episode.taskId === taskId);
  const context: SeriesContinuityContext = {
    episodeNumber: current?.episodeNumber ?? Math.max(0, ...series.episodes.map((episode) => episode.episodeNumber)) + 1,
    seriesTitle: brief(series.title, 160) ?? "",
    seriesDescription: brief(series.description, 1000),
    characterDescription: brief(series.characterDescription, 1200),
    seed: series.seed,
  };
  for (const episode of previousCompletedEpisodes(series, taskId)) {
    const task = await getTask(episode.taskId);
    if (task?.status !== "completed" || !task.script?.panels.length) continue;
    const panel = task.script.panels.at(-1)!;
    const ending = [brief(panel.scene, 500), brief(panel.dialogue, 300)].filter(Boolean).join(" ");
    if (!ending) continue;
    context.previousRecap = `Episode ${episode.episodeNumber} "${brief(episode.title, 160)}": ${ending}`;
    break;
  }
  return context;
}


/** Merge character arc recap with the latest episode ending while preserving the ending. */
export function mergeSeriesRecap(arcRecap: string, ending: string | undefined, limit = 2400): string {
  const cleanArc = arcRecap.trim();
  if (!ending) return cleanArc.slice(0, limit);
  const cleanEnding = ending.trim();
  const available = Math.max(0, limit - cleanEnding.length - 1);
  return `${cleanArc.slice(0, available)}\n${cleanEnding}`.slice(-limit);
}
