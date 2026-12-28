import {
  claimTaskScriptRun,
  finishTaskScriptRun,
  hasTaskScriptRun,
  updateTaskForScriptRun,
  getAllRelations,
  getCharacterById,
  getConfig,
  getTaskById,
  getEpisodeArcSnapshots,
  getSeriesById,
} from "@/lib/server/db";
import { runAccuracyResearch } from "@/lib/accuracy/research";
import { repairAccuracyIssues } from "@/lib/accuracy/repair";
import { reviewPanelClaims } from "@/lib/accuracy/claimReview";
import { buildCharacterContext, inferAppearingCharacters } from "@/lib/characterContext";
import { mergeSeriesRecap, resolveSeriesContinuity } from "@/lib/seriesContinuity";
import { QUALITY_PRESETS } from "@/lib/config/quality";
import { generateNarrativeOutline } from "@/lib/director";
import { stripDisallowedGuideCharacterFromScript } from "@/lib/guideCharacterPolicy";
import {
  buildEnhancedTopicFromResearch,
  generateScript,
  generateScriptStream,
  generateTopicResearch,
  type StreamChunkCallback,
} from "@/lib/llm";
import { repairScript } from "@/lib/scriptRepair";
import { applyCanonicalCharacterDesc, validateScript } from "@/lib/scriptValidator";
import { getWikipediaSummary, searchWikipedia } from "@/lib/server/wikipedia";
import type {
  Character,
  CharacterRelation,
  ComicScript,
  GenerateRequest,
  GenerateTask,
  PipelineStageTrace,
} from "@/lib/types";

class ScriptRunSuperseded extends Error {}

function assertCurrentRun(task: GenerateTask, runId: string): void {
  if (!hasTaskScriptRun(task.id, runId)) throw new ScriptRunSuperseded();
}

function persistTask(task: GenerateTask, runId: string): void {
  task.updatedAt = new Date();
  if (!updateTaskForScriptRun(task, runId)) throw new ScriptRunSuperseded();
}

function initTrace(task: GenerateTask): void {
  task.pipelineTrace = [];
}

function traceStart(task: GenerateTask, stage: PipelineStageTrace["stage"]): void {
  if (!task.pipelineTrace) {
    task.pipelineTrace = [];
  }
  task.pipelineTrace.push({
    stage,
    status: "running",
    startedAt: Date.now(),
    retryCount: 0,
  });
}

function traceEnd(task: GenerateTask, stage: PipelineStageTrace["stage"], error?: string): void {
  const entry = task.pipelineTrace?.find((item) => item.stage === stage && item.status === "running");
  if (!entry) {
    return;
  }

  entry.status = error ? "failed" : "completed";
  entry.completedAt = Date.now();
  if (error) {
    entry.error = error;
  }
}

function traceSkip(task: GenerateTask, stage: PipelineStageTrace["stage"]): void {
  if (!task.pipelineTrace) {
    task.pipelineTrace = [];
  }
  task.pipelineTrace.push({
    stage,
    status: "skipped",
    retryCount: 0,
  });
}

async function maybeEnrichResearchFromWikipedia(
  request: GenerateRequest,
  research: Awaited<ReturnType<typeof generateTopicResearch>>,
  task: GenerateTask,
  runId: string,
): Promise<void> {
  try {
    const isEnglishTopic = /^[\x00-\x7F]+$/.test(request.topic.trim());
    const wikiLang = isEnglishTopic ? "en" : "zh";
    assertCurrentRun(task, runId);
    const results = await searchWikipedia(request.topic, wikiLang);
    assertCurrentRun(task, runId);
    const topResult = results[0];
    if (!topResult) {
      return;
    }

    const summary = await getWikipediaSummary(topResult.title, wikiLang);
    assertCurrentRun(task, runId);
    if (!summary?.extract) {
      return;
    }

    const wikiSnippet = summary.extract.slice(0, 500).replace(/\n+/g, " ").trim();
    if (wikiSnippet.length <= 50) {
      return;
    }

    research.keyFacts.push(`[Wikipedia] ${wikiSnippet}`);
    if (summary.sections && research.knowledgeMap) {
      for (const section of summary.sections.slice(0, 5)) {
        if (!research.knowledgeMap.related.includes(section)) {
          research.knowledgeMap.related.push(section);
        }
      }
    }
  } catch (error) {
    assertCurrentRun(task, runId);
    console.warn("[TaskScriptRunner] Wikipedia enrichment failed (non-fatal):", error);
  }
}

async function runResearchPhase(task: GenerateTask, request: GenerateRequest, runId: string): Promise<string> {
  assertCurrentRun(task, runId);
  let enhancedTopic = request.topic;
  const qualityLevel = request.quality || "standard";

  const canUseTopicResearch =
    (!request.contentType || request.contentType === "science" || request.contentType === "xiaohongshu")
    && !request.wikipediaContent;
  const shouldResearch = qualityLevel === "fine" && canUseTopicResearch;

  if (shouldResearch) {
    try {
      const research = await generateTopicResearch(request.topic, request.llmConfig);
      assertCurrentRun(task, runId);
      await maybeEnrichResearchFromWikipedia(request, research, task, runId);
      assertCurrentRun(task, runId);

      task.topicResearch = {
        expandedDescription: research.expandedDescription,
        keyFacts: research.keyFacts,
        narrativeAngle: research.narrativeAngle,
        narrativeAngles: research.narrativeAngles,
        knowledgeMap: research.knowledgeMap,
      };
      task.progress = 10;
      enhancedTopic = buildEnhancedTopicFromResearch(research);
      persistTask(task, runId);
    } catch (error) {
      assertCurrentRun(task, runId);
      console.warn("[TaskScriptRunner] Topic research failed, using original topic:", error);
    }
  }

  assertCurrentRun(task, runId);
  const shouldRunAccuracyResearch =
    qualityLevel !== "fast"
    && (request.contentType === "science" || request.contentType === "wikipedia");
  if (shouldRunAccuracyResearch) {
    try {
      const config = getConfig();
      if (!config) {
        console.warn("[TaskScriptRunner] Accuracy config missing, skipping fact research");
      } else {
        const accuracyResearch = await runAccuracyResearch({
          topic: request.topic,
          contentType: request.contentType,
          wikipediaContent: request.wikipediaContent,
          accuracyConfig: config.accuracyConfig,
        });
        task.factPack = accuracyResearch.factPack;
        task.researchBrief = accuracyResearch.researchBrief;
        persistTask(task, runId);
      }
    } catch (error) {
      assertCurrentRun(task, runId);
      console.warn("[TaskScriptRunner] Accuracy research failed (non-fatal):", error);
    }
  }

  assertCurrentRun(task, runId);
  if (qualityLevel === "fine") {
    traceStart(task, "director");
    try {
      const outline = await generateNarrativeOutline(
        enhancedTopic,
        request.style,
        request.panelCount ?? undefined,
        request.llmConfig,
        request.contentType,
        task.topicResearch?.expandedDescription,
      );
      assertCurrentRun(task, runId);
      if (outline) {
        task.narrativeOutline = outline;
        persistTask(task, runId);
      }
      traceEnd(task, "director");
    } catch (error) {
      assertCurrentRun(task, runId);
      traceEnd(task, "director", error instanceof Error ? error.message : "Director failed");
      console.warn("[TaskScriptRunner] Outline generation failed (non-fatal):", error);
    }
  } else {
    traceSkip(task, "director");
  }

  return enhancedTopic;
}

function loadCharacters(request: GenerateRequest): Character[] {
  if (!request.characterIds?.length) {
    return [];
  }

  const characters: Character[] = [];
  for (const id of request.characterIds) {
    try {
      const character = getCharacterById(id);
      if (character) {
        characters.push(character);
      }
    } catch (error) {
      console.warn(`[TaskScriptRunner] Failed to load character ${id}, continuing without it:`, error);
    }
  }
  return characters;
}

async function buildSeriesContext(taskId: string, request: GenerateRequest, characters: Character[] = []) {
  if (!request.seriesId) return undefined;
  try {
    const series = getSeriesById(request.seriesId);
    if (!series) return undefined;
    const context = await resolveSeriesContinuity(series, taskId, getTaskById);
    if (characters.length > 0) {
      const currentIndex = series.episodes.findIndex((episode) => episode.taskId === taskId);
      const priorIds = (currentIndex < 0 ? series.episodes : series.episodes.slice(0, currentIndex))
        .filter((episode) => episode.status === "completed")
        .map((episode) => episode.taskId);
      const snapshots = getEpisodeArcSnapshots(priorIds, characters.map((character) => character.name));
      const arcRecap = snapshots.map((snapshot) => `Episode ${snapshot.episodeNumber} "${snapshot.title}": ${snapshot.characterSummary}`).join("\n");
      if (arcRecap) {
        // Keep the latest episode ending intact when character snapshots are long.
        const ending = context.previousRecap;
        context.previousRecap = mergeSeriesRecap(arcRecap, ending);
      }
    }
    return context;
  } catch (error) {
    console.warn("[TaskScriptRunner] Failed to load series context, continuing without it:", error);
    return undefined;
  }
}

function applyRequestedScriptSettings(
  script: ComicScript,
  request: GenerateRequest,
  seriesContext: { seed?: number } | undefined,
): void {
  script.style = request.style;
  script.companionStyle = request.companionStyle;
  script.stylePairingMode = request.stylePairingMode;
  if (seriesContext?.seed !== undefined) script.seed = seriesContext.seed;
}

async function runScriptPhase(
  task: GenerateTask,
  request: GenerateRequest,
  enhancedTopic: string,
  runId: string,
): Promise<void> {
  assertCurrentRun(task, runId);
  const qualityPreset = QUALITY_PRESETS[request.quality || "standard"];
  const finalTopic = qualityPreset.promptHint
    ? `${enhancedTopic}\n\n[Generation quality requirement: ${qualityPreset.promptHint}]`
    : enhancedTopic;

  const characters = loadCharacters(request);
  const character = characters[0];
  if (character) {
    task.character = character;
  }

  let relations: CharacterRelation[] = [];
  if (characters.length > 0) {
    try {
      const characterIds = new Set(characters.map((item) => item.id));
      relations = getAllRelations().filter((relation) =>
        characterIds.has(relation.fromId) || characterIds.has(relation.toId),
      );
    } catch (error) {
      console.warn("[TaskScriptRunner] Failed to load character relations, continuing without them:", error);
    }
  }

  const seriesContext = await buildSeriesContext(task.id, request, characters);
  const characterContext = buildCharacterContext(characters, relations, seriesContext);
  const topicWithCharacters = characterContext.text
    ? `${finalTopic}\n\n${characterContext.text}`
    : finalTopic;

  let lastStreamPersistAt = 0;
  let streamPersisted = false;
  const onChunk: StreamChunkCallback = (_chunk, accumulated) => {
    assertCurrentRun(task, runId);
    task.streamText = accumulated;
    task.progress = Math.min(25, 10 + Math.floor(accumulated.length / 80));
    const now = Date.now();
    if (!streamPersisted || now - lastStreamPersistAt >= 250) {
      streamPersisted = true;
      lastStreamPersistAt = now;
      persistTask(task, runId);
    }
  };

  let script: ComicScript;
  try {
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
      undefined,
      request.novelMeta,
      request.wikipediaContent,
      request.allowGuideCharacter,
      task.narrativeOutline,
      task.factPack,
      request.companionStyle,
      request.stylePairingMode,
    );
  } catch (error) {
    assertCurrentRun(task, runId);
    console.warn("[TaskScriptRunner] Stream generation failed, falling back to non-stream:", error);
    task.streamText = undefined;
    task.progress = Math.max(task.progress, 12);
    persistTask(task, runId);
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

  assertCurrentRun(task, runId);
  task.streamText = undefined;

  if (request.allowGuideCharacter === false && !character) {
    script = stripDisallowedGuideCharacterFromScript(script);
  }

  if (request.referenceImage) {
    script.referenceImage = request.referenceImage;
  }
  if (request.referenceImages?.length) {
    script.referenceImages = request.referenceImages;
  }
  if (request.controlMode) {
    script.controlMode = request.controlMode;
  }

  if (characterContext.characterNames.length > 0) {
    for (const panel of script.panels) {
      panel.appearingCharacters = inferAppearingCharacters(
        panel.scene || "",
        panel.dialogue || "",
        characterContext.characterNames,
      );
    }
  }

  applyRequestedScriptSettings(script, request, seriesContext);
  task.script = script;
  task.progress = 26;
  persistTask(task, runId);
  traceStart(task, "validate");
  let validation = validateScript(script, {
    contentType: request.contentType,
    narrativeOutline: task.narrativeOutline,
  });
  const actionableWarnings = validation.warnings.filter(
    (warning) => warning.severity === "critical" || warning.severity === "warning",
  );
  traceEnd(task, "validate");

  if (actionableWarnings.length > 0) {
    traceStart(task, "repair");
    task.progress = 27;
    persistTask(task, runId);
    let repairRounds = 0;
    let currentWarnings = actionableWarnings;
    while (currentWarnings.length > 0 && repairRounds < 2) {
      repairRounds += 1;
      task.progress = Math.min(28, 27 + repairRounds);
      persistTask(task, runId);
      try {
        const repaired = await repairScript(script, currentWarnings, request.llmConfig, {
          contentType: request.contentType,
          narrativeOutline: task.narrativeOutline,
        });
        assertCurrentRun(task, runId);
        if (!repaired) {
          break;
        }

        script = repaired;
        validation = validateScript(script, {
          contentType: request.contentType,
          narrativeOutline: task.narrativeOutline,
        });
        currentWarnings = validation.warnings.filter(
          (warning) => warning.severity === "critical" || warning.severity === "warning",
        );
      } catch (error) {
        assertCurrentRun(task, runId);
        console.warn("[TaskScriptRunner] Script repair failed, keeping current script:", error);
        break;
      }
    }

    if (repairRounds > 0) {
      task.scriptRepairRounds = repairRounds;
    }
    traceEnd(task, "repair");
  } else {
    traceSkip(task, "repair");
  }

  applyRequestedScriptSettings(script, request, seriesContext);
  task.script = script;
  task.scriptValidation = validation;
  applyCanonicalCharacterDesc(script);

  if (task.factPack && (request.contentType === "science" || request.contentType === "wikipedia")) {
    task.progress = 29;
    persistTask(task, runId);
    traceStart(task, "accuracy");
    let accuracyReview = reviewPanelClaims(script, task.factPack);
    let accuracyRepairRounds = 0;
    while (accuracyReview.status === "repair_required" && accuracyRepairRounds < 2) {
      accuracyRepairRounds += 1;
      const repaired = await repairAccuracyIssues(script, accuracyReview, task.factPack, request.llmConfig);
      assertCurrentRun(task, runId);
      if (!repaired) {
        break;
      }
      script = repaired;
      applyRequestedScriptSettings(script, request, seriesContext);
      task.script = script;
      accuracyReview = reviewPanelClaims(script, task.factPack);
    }

    task.accuracyReview = accuracyReview;

    if (accuracyReview.status === "blocked") {
      traceEnd(task, "accuracy", "高风险事实冲突，脚本未通过准确性校验");
      applyRequestedScriptSettings(script, request, seriesContext);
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
      persistTask(task, runId);
      return;
    }

    traceEnd(task, "accuracy");
  } else {
    traceSkip(task, "accuracy");
  }

  applyRequestedScriptSettings(script, request, seriesContext);
  task.script = script;
  task.progress = 30;
  task.streamText = undefined;
  task.status = "script_ready";
  task.error = undefined;
  persistTask(task, runId);
}

export async function runResearchAndScriptTask(
  taskId: string,
  request: GenerateRequest,
): Promise<void> {
  const claimed = claimTaskScriptRun(taskId);
  if (!claimed) return;
  const { task, runId } = claimed;

  try {
    // Resolve references for both newly queued requests and resumed scripts.
    const llmId = request.llmConfigId ?? request.llmConfig?.configId;
    const imageId = request.imageConfigId ?? request.imageConfig?.configId;
    if (llmId || imageId) {
      const config = getConfig();
      const llm = llmId ? config?.llmConfigs.find((item) => item.id === llmId) : undefined;
      const image = imageId ? config?.imageConfigs.find((item) => item.id === imageId) : undefined;
      if ((llmId && !llm) || (imageId && !image)) {
        throw new Error("所选模型配置已删除或不可用，请重新选择配置");
      }
      request = {
        ...request,
        llmConfigId: llmId,
        imageConfigId: imageId,
        llmConfig: llm ? { apiUrl: llm.apiUrl, apiKey: llm.apiKey, model: llm.model, provider: llm.protocolType } : request.llmConfig,
        imageConfig: image ? { configId: image.id, configRole: "image", apiUrl: image.apiUrl, apiKey: image.apiKey, model: image.model, endpointType: image.endpointType, size: image.size, comfyuiWorkflow: image.comfyuiWorkflow } : request.imageConfig,
      };
    }
    task.status = "research_running";
    task.progress = 5;
    task.error = undefined;
    task.streamText = undefined;
    task.contentType = request.contentType;
    task.generationConfig = {
      contentType: request.contentType,
      llmModel: request.llmConfig?.model,
      llmProvider: request.llmConfig?.provider,
      imageModel: request.imageConfig?.model,
      imageProvider: request.imageConfig?.endpointType,
      quality: request.quality,
      allowGuideCharacter: request.allowGuideCharacter,
      generatedAt: new Date().toISOString(),
      seriesId: request.seriesId,
      characterIds: request.characterIds,
    };
    if (request.presetSnapshot) {
      task.presetSnapshot = request.presetSnapshot;
    }
    initTrace(task);
    persistTask(task, runId);

    traceStart(task, "research");
    persistTask(task, runId);
    let enhancedTopic: string;
    try {
      enhancedTopic = await runResearchPhase(task, request, runId);
      traceEnd(task, "research");
    } catch (error) {
      traceEnd(task, "research", error instanceof Error ? error.message : "Unknown error");
      throw error;
    }

    task.status = "script_running";
    persistTask(task, runId);

    traceStart(task, "script");
    persistTask(task, runId);
    try {
      await runScriptPhase(task, request, enhancedTopic, runId);
      traceEnd(task, "script");
      persistTask(task, runId);
    } catch (error) {
      traceEnd(task, "script", error instanceof Error ? error.message : "Unknown error");
      throw error;
    }

    // Auto-continue to image generation if preset allows it
    if ((task.status as string) === "script_ready" && request.presetSnapshot?.pauseAfterScript === false) {
      try {
        // Create durable panel jobs before handing the task to the queue runtime.
        // The runtime only processes persisted jobs, so enqueueing an empty task
        // would leave auto-generation stuck at script_ready.
        if (!request.imageConfigId && !request.imageConfig?.apiUrl) {
          return;
        }
        const [{ enqueuePanelImageJobs }, { getTaskRuntime }] = await Promise.all([
          import("./imageRunner"),
          import("./runtime"),
        ]);
        assertCurrentRun(task, runId);
        await enqueuePanelImageJobs(task.id, {
          panelIndices: task.script?.panels.map((_panel, index) => index) ?? [],
          imageConfigId: request.imageConfigId,
          imageConfig: request.imageConfig,
          llmConfig: request.llmConfig,
        }, runId);

        assertCurrentRun(task, runId);
        getTaskRuntime().enqueueImageQueue(task.id, {
          llmConfig: request.llmConfig,
          imageConfig: request.imageConfig,
        });
      } catch (error) {
        assertCurrentRun(task, runId);
        console.error(`[TaskScriptRunner] Failed to auto-enqueue image queue for ${task.id}:`, error);
        // Task stays at script_ready; user can manually continue
      }
    }
  } catch (error) {
    if (error instanceof ScriptRunSuperseded || !hasTaskScriptRun(taskId, runId)) return;
    task.status = "failed";
    task.error = error instanceof Error ? error.message : "Unknown error";
    task.streamText = undefined;
    // A deletion in another process may win even between the check and write.
    updateTaskForScriptRun({ ...task, updatedAt: new Date() }, runId);
  } finally {
    finishTaskScriptRun(taskId, runId);
  }
}
