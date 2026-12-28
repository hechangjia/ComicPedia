import { GenerateRequest, GenerateTask, ComicScript, Character, CharacterRelation } from "@/lib/types";
import { generateScript, generateScriptStream, StreamChunkCallback } from "@/lib/llm";
import { validateScript, applyCanonicalCharacterDesc } from "@/lib/scriptValidator";
import { repairScript } from "@/lib/scriptRepair";
import { reviewPanelClaims } from "@/lib/accuracy/claimReview";
import { repairAccuracyIssues } from "@/lib/accuracy/repair";
import { stripDisallowedGuideCharacterFromScript } from "@/lib/guideCharacterPolicy";
import { getSeries } from "@/lib/client/db";
import { mergeSeriesRecap, resolveSeriesContinuity, type SeriesContinuityContext } from "@/lib/seriesContinuity";
import { QUALITY_PRESETS } from "@/lib/config/quality";
import { buildCharacterContext, inferAppearingCharacters } from "@/lib/characterContext";
import { getCharacter, getTask, saveTask, notifyListeners, traceStart, traceEnd, traceSkip } from "./shared";

function applySeriesSeed(script: ComicScript, context: SeriesContinuityContext | undefined): void {
  if (context?.seed !== undefined) script.seed = context.seed;
}

/**
 * Phase 1: Script Generation + validation + repair + accuracy review.
 * Mutates task in place. Returns when task reaches script_ready or failed.
 */
export async function runScriptPhase(
  task: GenerateTask,
  request: GenerateRequest,
  enhancedTopic: string,
  signal?: AbortSignal,
): Promise<void> {
  let lastNotifyTime = 0;
  const NOTIFY_THROTTLE_MS = 100;

  const onChunk: StreamChunkCallback = (_chunk, accumulated) => {
    task!.streamText = accumulated;
    task!.progress = Math.min(25, 10 + Math.floor(accumulated.length / 80));

    const now = Date.now();
    if (now - lastNotifyTime >= NOTIFY_THROTTLE_MS) {
      lastNotifyTime = now;
      notifyListeners(task!);
    }
  };

  let script: ComicScript;

  const qualityPreset = QUALITY_PRESETS[request.quality || "standard"];
  const finalTopic = qualityPreset.promptHint
    ? `${enhancedTopic}\n\n[Generation quality requirement: ${qualityPreset.promptHint}]`
    : enhancedTopic;

  // Resolve characters from characterIds (load ALL, not just first)
  const characters: Character[] = [];
  if (request.characterIds && request.characterIds.length > 0) {
    for (const id of request.characterIds) {
      try {
        const char = await getCharacter(id);
        if (char) characters.push(char);
      } catch { /* skip unavailable characters */ }
    }
  }
  // Backward compat: set task.character to the first character
  const character = characters.length > 0 ? characters[0] : undefined;
  if (character) {
    task.character = character;
  }

  // Build multi-character context block with relations from API
  let relations: CharacterRelation[] = [];
  if (characters.length > 0) {
    try {
      const relRes = await fetch('/api/relations');
      if (relRes.ok) {
        const allRelations: CharacterRelation[] = await relRes.json();
        const charIds = new Set(characters.map(c => c.id));
        relations = allRelations.filter(r => charIds.has(r.fromId) || charIds.has(r.toId));
      }
    } catch { /* relations are optional enrichment — degrade gracefully */ }
  }

  let seriesContext: SeriesContinuityContext | undefined;
  if (request.seriesId) {
    try {
      const series = await getSeries(request.seriesId);
      if (series) {
        seriesContext = await resolveSeriesContinuity(series, task.id, getTask);
        if (characters.length > 0) {
          const currentIndex = series.episodes.findIndex((episode) => episode.taskId === task.id);
          const priorIds = (currentIndex < 0 ? series.episodes : series.episodes.slice(0, currentIndex))
            .filter((episode) => episode.status === "completed")
            .map((episode) => episode.taskId);
          const names = characters.map((character) => character.name).join(",");
          const snapshotsResponse = await fetch(`/api/series/${request.seriesId}/arc-snapshots?characterNames=${encodeURIComponent(names)}`);
          if (snapshotsResponse.ok) {
            const snapshots = await snapshotsResponse.json() as Array<{ taskId: string; episodeNumber: number; title: string; characterSummary: string }>;
            const allowed = new Set(priorIds);
            const arcRecap = snapshots.filter((snapshot) => allowed.has(snapshot.taskId))
              .map((snapshot) => `Episode ${snapshot.episodeNumber} "${snapshot.title}": ${snapshot.characterSummary}`).join("\n");
            if (arcRecap) {
              const ending = seriesContext.previousRecap;
              seriesContext.previousRecap = mergeSeriesRecap(arcRecap, ending);
            }
          }
        }
      }
    } catch { /* series context is optional enrichment */ }
  }

  const charContext = buildCharacterContext(characters, relations, seriesContext);
  const characterContextText = charContext.text;

  // Inject multi-character context into topic for LLM prompt
  const topicWithCharacters = characterContextText
    ? `${finalTopic}\n\n${characterContextText}`
    : finalTopic;

  try {
    if (!task.streamText) {
      task.streamText = "正在生成脚本...（本地模型首次加载可能需要等待）";
      notifyListeners(task);
    }

    script = await generateScriptStream(
      topicWithCharacters,
      request.style,
      request.panelCount ?? undefined,
      request.llmConfig,
      request.contentType,
      request.poetryGenre,
      request.poetryMeta,
      character,
      onChunk,
      signal,
      request.novelMeta,
      request.wikipediaContent,
      request.allowGuideCharacter,
      task.narrativeOutline,
      task.factPack,
      request.companionStyle,
      request.stylePairingMode,
    );
  } catch (streamErr) {
    if (signal?.aborted) throw streamErr;

    console.warn("[Generator] Stream generation failed, falling back to non-stream:", streamErr);
    task.streamText = undefined;
    notifyListeners(task);

    script = await generateScript(
      topicWithCharacters,
      request.style,
      request.panelCount ?? undefined,
      request.llmConfig,
      request.contentType,
      request.poetryGenre,
      request.poetryMeta,
      character,
      request.novelMeta,
      request.wikipediaContent,
      request.allowGuideCharacter,
      task.narrativeOutline,
      task.factPack,
      request.companionStyle,
      request.stylePairingMode,
    );
  }

  task.streamText = undefined;

  // Preserve the user-selected style pairing in the durable script snapshot.
  script.style = request.style;
  script.companionStyle = request.companionStyle;
  script.stylePairingMode = request.stylePairingMode;

  if (request.allowGuideCharacter === false && !character) {
    script = stripDisallowedGuideCharacterFromScript(script);
  }

  if (request.referenceImage) {
    script.referenceImage = request.referenceImage;
  }
  if (request.referenceImages && request.referenceImages.length > 0) {
    script.referenceImages = request.referenceImages;
  }
  if (request.controlMode) {
    script.controlMode = request.controlMode;
  }

  if (seriesContext?.seed !== undefined) script.seed = seriesContext.seed;
  task.script = script;
  task.progress = 30;

  // ── Post-processing: infer appearing characters per panel ──
  if (charContext.characterNames.length > 0 && script.panels) {
    for (const panel of script.panels) {
      panel.appearingCharacters = inferAppearingCharacters(
        panel.scene || "",
        panel.dialogue || "",
        charContext.characterNames,
      );
    }
  }

  // ── 脚本后校验：纯规则，零 LLM 调用 ──
  traceStart(task, "validate");
  let validation = validateScript(script, {
    contentType: request.contentType,
    narrativeOutline: task.narrativeOutline,
  });

  // ── P0: 脚本自修复 Agent ──
  const actionableWarnings = validation.warnings.filter(w => w.severity === "critical" || w.severity === "warning");
  traceEnd(task, "validate");

  if (actionableWarnings.length > 0) {
    traceStart(task, "repair");
    let repairRounds = 0;
    const MAX_REPAIR_ROUNDS = 2;
    let currentWarnings = actionableWarnings;

    while (currentWarnings.length > 0 && repairRounds < MAX_REPAIR_ROUNDS) {
      repairRounds++;
      try {
        task.streamText = `正在自动修复脚本（第${repairRounds}轮，${currentWarnings.length}个问题）...`;
        notifyListeners(task);

        const repaired = await repairScript(script, currentWarnings, request.llmConfig, {
          contentType: request.contentType,
          narrativeOutline: task.narrativeOutline,
        });
        if (!repaired) break;

        script = repaired;
        validation = validateScript(script, {
          contentType: request.contentType,
          narrativeOutline: task.narrativeOutline,
        });
        currentWarnings = validation.warnings.filter(w => w.severity === "critical" || w.severity === "warning");
      } catch (repairErr) {
        console.warn("[ScriptRepair] Repair round failed, keeping current script:", repairErr);
        break;
      }
    }

    if (repairRounds > 0) {
      task.scriptRepairRounds = repairRounds;
      console.log(`[ScriptRepair] ${repairRounds} round(s) completed, remaining actionable: ${currentWarnings.length}`);
    }
    traceEnd(task, "repair");
  } else {
    traceSkip(task, "repair");
  }

  task.scriptValidation = validation;
  if (validation.warnings.length > 0) {
    console.log(`[ScriptValidator] ${validation.warnings.length} warnings:`,
      validation.warnings.map(w => `[${w.severity}] ${w.message}`));
  }

  // ── 角色描述标准化 ──
  applyCanonicalCharacterDesc(script);

  if (task.factPack && (request.contentType === "science" || request.contentType === "wikipedia")) {
    traceStart(task, "accuracy");
    let accuracyReview = reviewPanelClaims(script, task.factPack);

    let accuracyRepairRounds = 0;
    while (accuracyReview.status === "repair_required" && accuracyRepairRounds < 2) {
      accuracyRepairRounds += 1;
      const repaired = await repairAccuracyIssues(script, accuracyReview, task.factPack, request.llmConfig);
      if (!repaired) break;
      script = repaired;
      script.style = request.style;
      script.companionStyle = request.companionStyle;
      script.stylePairingMode = request.stylePairingMode;
      applySeriesSeed(script, seriesContext);
      task.script = script;
      accuracyReview = reviewPanelClaims(script, task.factPack);
    }

    task.accuracyReview = accuracyReview;

    if (accuracyReview.status === "blocked") {
      traceEnd(task, "accuracy", "高风险事实冲突，脚本未通过准确性校验");
      script.style = request.style;
      script.companionStyle = request.companionStyle;
      script.stylePairingMode = request.stylePairingMode;
      applySeriesSeed(script, seriesContext);
      task.script = script;
      task.streamText = undefined;
      task.status = "failed";
      task.error = "高风险事实冲突，脚本未通过准确性校验";
      task.accuracyErrorSummary = {
        status: "blocked",
        blockingIssueCount: accuracyReview.blockingIssueCount,
        panels: accuracyReview.panels,
        generatedAt: new Date().toISOString(),
        sourceCoverage: accuracyReview.sourceCoverage,
      };
      task.updatedAt = new Date();
      await saveTask(task);
      notifyListeners(task);
      return;
    }
    traceEnd(task, "accuracy");
  } else {
    traceSkip(task, "accuracy");
  }

  task.progress = 30;
  task.streamText = undefined;
  task.status = "script_ready";
  task.updatedAt = new Date();
  await saveTask(task);
  notifyListeners(task);
}
