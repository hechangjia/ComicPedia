"use client";

import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  ComicStyle,
  StylePairingMode,
  ContentType,
  DifficultyLevel,
  GenerateRequest,
  GenerationQuality,
  GenerationPresetSnapshot,
  ReferenceImageEntry,
  ReferenceGenMode,
  Character,
} from "@/lib/types";
import { useConfigCheck, useConfigSnapshot, getStoredConfigSnapshot, getStoredConfigs, getStoredRequestConfigs } from "@/hooks/useAPIConfig";
import { startGeneration } from "@/lib/client/generator";
import { generateReferenceImagePrompt, generateCharacterPrompts } from "@/lib/llm";
import { getImageAdapter } from "@/lib/imageGen";
import { extractReferenceEntries } from "@/components/CharacterPicker";
import { urlToBase64, createReferenceEntry } from "@/lib/utils";
import { buildGenerationSnapshot, type GenerationPresetId } from "@/lib/config/generationPresets";

import { buildCreationPreflight, type CreationPreflight } from "@/lib/creation/preflight";
import { normalizeStyleSelection, swapPrimaryCompanion } from "@/lib/config/styleSelection";

// ============================================================
// 类型定义
// ============================================================

/** 各内容类型 Form 需要提供的差异化配置 */
export interface ContentFormConfig {
  /** 内容类型标识 */
  contentType: ContentType;
  /** 默认画风 */
  defaultStyle: ComicStyle;
  /** 是否在当前表单中暴露“允许引导角色”开关 */
  showGuideCharacterToggle?: boolean;
  /** “允许引导角色”默认值 */
  defaultAllowGuideCharacter?: boolean;
  /** 面板数上限（传给 PanelCountSelector） */
  maxPanelCount?: number;
  /** 主输入为空时的验证提示文案 */
  emptyInputMessage: string;
  /** Optional series association supplied by the creation route. */
  seriesId?: string;
  /** A newly selected template takes precedence over saved visual settings. */
  fromTemplate?: boolean;
  /** Style seeded by a series or a template. */
  initialStyle?: ComicStyle;
  initialCompanionStyle?: ComicStyle;
  initialStylePairingMode?: StylePairingMode;
  initialPanelCount?: number;
}

/** useContentForm 返回的共享状态和方法 */
export interface ContentFormState {
  // 路由/配置
  router: ReturnType<typeof useRouter>;
  configStatus: ReturnType<typeof useConfigCheck>;

  preflight: CreationPreflight;
  effectivePreset: GenerationPresetSnapshot;
  // 共享状态
  style: ComicStyle;
  setStyle: (s: ComicStyle) => void;
  companionStyle?: ComicStyle;
  setCompanionStyle: (s: ComicStyle | undefined) => void;
  stylePairingMode: StylePairingMode;
  setStylePairingMode: (mode: StylePairingMode) => void;
  panelCount: number | null;
  setPanelCount: (n: number | null) => void;
  customPanelCount: string;
  setCustomPanelCount: (s: string) => void;
  isLoading: boolean;
  error: string;
  setError: (s: string) => void;
  selectedLLMId: string | null;
  setSelectedLLMId: (s: string | null) => void;
  selectedImageId: string | null;
  setSelectedImageId: (s: string | null) => void;
  selectedPresetId: GenerationPresetId;
  setSelectedPresetId: React.Dispatch<React.SetStateAction<GenerationPresetId>>;
  advancedSettings: Partial<GenerationPresetSnapshot>;
  setAdvancedSettings: React.Dispatch<React.SetStateAction<Partial<GenerationPresetSnapshot>>>;
  quality: GenerationQuality;
  setQuality: (q: GenerationQuality) => void;
  difficulty: DifficultyLevel;
  setDifficulty: (d: DifficultyLevel) => void;
  showGuideCharacterToggle: boolean;
  allowGuideCharacter: boolean;
  setAllowGuideCharacter: (allow: boolean) => void;

  // 参考图状态
  referenceImage: string | undefined;
  setReferenceImage: (s: string | undefined) => void;
  referenceImages: string[];
  setReferenceImages: React.Dispatch<React.SetStateAction<string[]>>;
  referenceLabels: string[];
  setReferenceLabels: React.Dispatch<React.SetStateAction<string[]>>;
  controlMode: "HED" | "Canny" | "Depth";
  setControlMode: (m: "HED" | "Canny" | "Depth") => void;
  referenceEntries: ReferenceImageEntry[];
  setReferenceEntries: React.Dispatch<React.SetStateAction<ReferenceImageEntry[]>>;
  genMode: ReferenceGenMode;
  setGenMode: (m: ReferenceGenMode) => void;

  // 角色状态
  selectedCharacterIds: string[];
  setSelectedCharacterIds: (ids: string[]) => void;

  // 共享回调
  handleCharacterSelection: (ids: string[], characters: Character[]) => void;
  handleAIGenerateReference: () => Promise<void>;
  handleAIGenerateCharacters: (names: string[]) => Promise<void>;
  handleRegenerateFormRef: (refIndex: number, prompt: string) => Promise<void>;
  handleFormRefVersionChange: (refIndex: number, versionIndex: number) => void;

  /**
   * 通用提交处理器。
   * 调用方提供主输入文本和额外的 payload 字段（content-type 特有部分）。
   */
  handleSubmit: (
    inputText: string,
    extraPayload?: Partial<GenerateRequest>,
  ) => Promise<void>;

  /** 获取草稿中保存的主输入文本 */
  getDraftInputText: () => string;
  /** 清除草稿 */
  clearDraft: () => void;
}

// ============================================================
// Hook 实现
// ============================================================

/**
 * 提取 4 个 Form 组件的共享状态和逻辑。
 *
 * 每个 Form 仅需提供：
 * 1. ContentFormConfig（静态配置）
 * 2. inputText（主输入文本，如 topic/content）
 * 3. extraPayload（提交时的额外字段，如 poetryGenre/novelMeta）
 */
export function useContentForm(
  config: ContentFormConfig,
  /** 主输入文本的实时引用（用于 AI 参考图生成时校验） */
  getInputText: () => string,
): ContentFormState {
  const router = useRouter();
  const configStatus = useConfigCheck();
  const configSnapshot = useConfigSnapshot();
  const submissionPending = useRef(false);
  const DRAFT_KEY = config.seriesId
    ? `comicpedia_draft_${config.contentType}_series_${encodeURIComponent(config.seriesId)}`
    : `comicpedia_draft_${config.contentType}`;

  // 共享状态
  const [style, setStyleState] = useState<ComicStyle>(config.initialStyle ?? config.defaultStyle);
  const styleSourceRef = useRef<"default" | "explicit" | "character">(config.initialStyle ? "explicit" : "default");
  const [companionStyle, setCompanionStyleState] = useState<ComicStyle | undefined>(config.initialCompanionStyle);
  const [stylePairingMode, setStylePairingModeState] = useState<StylePairingMode>(config.initialStylePairingMode ?? (config.initialCompanionStyle ? "supporting" : "single"));
  const [panelCount, setPanelCount] = useState<number | null>(config.initialPanelCount ?? null);
  const [customPanelCount, setCustomPanelCount] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedLLMId, setSelectedLLMId] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<GenerationPresetId>("balanced-auto");
  const [advancedSettings, setAdvancedSettings] = useState<Partial<GenerationPresetSnapshot>>({});
  const [quality, setQuality] = useState<GenerationQuality>("standard");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("medium");
  const [allowGuideCharacter, setAllowGuideCharacter] = useState<boolean>(config.defaultAllowGuideCharacter ?? true);

  // A mode change can also clear its companion in the same event. Flush a
  // single snapshot after React has committed all changes from that event.
  const flushStyleDraft = useRef(false);
  const styleSnapshotRef = useRef({ style, companionStyle, stylePairingMode });
  useEffect(() => {
    styleSnapshotRef.current = { style, companionStyle, stylePairingMode };
  }, [companionStyle, style, stylePairingMode]);
  const setStyle = useCallback((nextStyle: ComicStyle) => {
    const current = styleSnapshotRef.current;
    const next = swapPrimaryCompanion(current, nextStyle);
    styleSourceRef.current = "explicit";
    setStyleState(next.style);
    setCompanionStyleState(next.companionStyle);
    flushStyleDraft.current = true;
  }, []);

  const setCompanionStyle = useCallback((nextCompanion: ComicStyle | undefined) => {
    styleSourceRef.current = "explicit";
    setCompanionStyleState(nextCompanion);
    flushStyleDraft.current = true;
  }, []);

  const setStylePairingMode = useCallback((nextMode: StylePairingMode) => {
    styleSourceRef.current = "explicit";
    setStylePairingModeState(nextMode);
    if (nextMode === "single") setCompanionStyleState(undefined);
    flushStyleDraft.current = true;
  }, []);

  // 参考图状态
  const [referenceImage, setReferenceImage] = useState<string | undefined>();
  const [referenceImages, setReferenceImages] = useState<string[]>([]);
  const [referenceLabels, setReferenceLabels] = useState<string[]>([]);
  const [controlMode, setControlMode] = useState<"HED" | "Canny" | "Depth">("HED");
  const [referenceEntries, setReferenceEntries] = useState<ReferenceImageEntry[]>([]);
  const [genMode, setGenMode] = useState<ReferenceGenMode>("controlnet");

  // 角色状态
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);

  // ---- 草稿自动保存/恢复 ----
  // 恢复草稿
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (typeof draft !== "object" || draft === null) return;
      const timer = setTimeout(() => {
        const normalized = normalizeStyleSelection(draft);
        if (!config.fromTemplate && normalized.style) {
          styleSourceRef.current = "explicit";
          setStyleState(normalized.style);
          setCompanionStyleState(normalized.companionStyle);
          setStylePairingModeState(normalized.stylePairingMode);
        }
        if (!config.fromTemplate && config.initialPanelCount === undefined) {
          if (draft.panelCount === null || Number.isSafeInteger(draft.panelCount)) setPanelCount(draft.panelCount);
          if (typeof draft.customPanelCount === "string") setCustomPanelCount(draft.customPanelCount);
        }
        if (draft.quality) setQuality(draft.quality);
        if (draft.difficulty) setDifficulty(draft.difficulty);
        if (typeof draft.allowGuideCharacter === "boolean") setAllowGuideCharacter(draft.allowGuideCharacter);
      }, 0);
      return () => clearTimeout(timer);
    } catch {
      // 草稿损坏，忽略
    }
  }, [DRAFT_KEY, config.fromTemplate, config.initialPanelCount]);

  // Flush the current snapshot on reload, never a draft already cleared on submit.
  const draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const saveDraft = () => {
      if (draftTimer.current === undefined) return;
      clearTimeout(draftTimer.current);
      draftTimer.current = undefined;
      try {
        const draft = {
          style, companionStyle: stylePairingMode === "single" ? undefined : companionStyle, stylePairingMode,
          panelCount, customPanelCount, quality, difficulty, allowGuideCharacter,
          inputText: getInputText().slice(0, 5000),
          savedAt: Date.now(),
        };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // localStorage 满或不可用，忽略
      }
    };
    draftTimer.current = setTimeout(saveDraft, 500);
    if (flushStyleDraft.current) {
      flushStyleDraft.current = false;
      saveDraft();
    }
    window.addEventListener("pagehide", saveDraft);
    return () => {
      window.removeEventListener("pagehide", saveDraft);
      clearTimeout(draftTimer.current);
      draftTimer.current = undefined;
    };
  }, [DRAFT_KEY, allowGuideCharacter, difficulty, getInputText, panelCount, customPanelCount, quality, style, companionStyle, stylePairingMode]);

  /** 获取已保存的草稿输入文本（供 Form 组件恢复主输入） */
  const getDraftInputText = useCallback((): string => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return "";
      const draft = JSON.parse(raw);
      return typeof draft?.inputText === "string" ? draft.inputText : "";
    } catch {
      return "";
    }
  }, [DRAFT_KEY]);

  /** 清除草稿（提交成功后调用） */
  const clearDraft = useCallback(() => {
    clearTimeout(draftTimer.current);
    draftTimer.current = undefined;
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* noop */ }
  }, [DRAFT_KEY]);

  // ---- 共享回调 ----

  const handleCharacterSelection = useCallback((ids: string[], characters: Character[]) => {
    setSelectedCharacterIds(ids);
    if (characters.length > 0) {
      const entries = extractReferenceEntries(characters);
      setReferenceEntries(entries);
      setReferenceImages(entries.map((e) => e.imageUrl));
      setReferenceLabels(entries.map((e) => e.label));
      setReferenceImage(entries.length > 0 ? entries[0].imageUrl : undefined);

      // Auto-sync character style to form — use first selected character's style
      const primaryChar = characters[0];
      if (primaryChar.style && styleSourceRef.current === "default") {
        styleSourceRef.current = "character";
        setStyleState(primaryChar.style);
      }
    } else {
      if (styleSourceRef.current === "character") {
        styleSourceRef.current = config.initialStyle ? "explicit" : "default";
        setStyleState(config.initialStyle ?? config.defaultStyle);
      }
    }
  }, [config.defaultStyle, config.initialStyle]);

  const handleAIGenerateReference = useCallback(async () => {
    const inputText = getInputText();
    if (!inputText.trim()) {
      throw new Error(config.emptyInputMessage);
    }
    const { llmConfig, imageConfig } = getStoredRequestConfigs(
      selectedLLMId ?? undefined,
      selectedImageId ?? undefined,
    );
    if (!llmConfig) throw new Error("请先配置 LLM API");
    if (!imageConfig) throw new Error("请先配置文生图 API");

    const refPrompt = await generateReferenceImagePrompt(inputText, style, llmConfig);
    const adapter = getImageAdapter(imageConfig);
    const imageUrl = await adapter.generate(refPrompt, style);
    const base64 = await urlToBase64(imageUrl);

    setReferenceImages((prev) => [...prev, base64]);
    setReferenceLabels((prev) => [...prev, ""]);
    setReferenceImage(base64);
    setReferenceEntries((prev) => [...prev, createReferenceEntry(base64, refPrompt, "", "ai")]);
  }, [config.emptyInputMessage, getInputText, selectedLLMId, selectedImageId, style]);

  const handleAIGenerateCharacters = useCallback(async (names: string[]) => {
    const inputText = getInputText();
    if (!inputText.trim()) {
      throw new Error(config.emptyInputMessage);
    }
    const { llmConfig, imageConfig } = getStoredRequestConfigs(
      selectedLLMId ?? undefined,
      selectedImageId ?? undefined,
    );
    if (!llmConfig) throw new Error("请先配置 LLM API");
    if (!imageConfig) throw new Error("请先配置文生图 API");

    const characterPrompts = await generateCharacterPrompts(names, inputText, style, llmConfig);
    const adapter = getImageAdapter(imageConfig);
    const newEntries: ReferenceImageEntry[] = [];

    for (const cp of characterPrompts) {
      const imageUrl = await adapter.generate(cp.prompt, style);
      const base64 = await urlToBase64(imageUrl);
      newEntries.push(createReferenceEntry(base64, cp.prompt, cp.name, "ai"));
    }

    setReferenceImages((prev) => [...prev, ...newEntries.map((e) => e.imageUrl)]);
    setReferenceLabels((prev) => [...prev, ...newEntries.map((e) => e.label)]);
    if (newEntries.length > 0) setReferenceImage(newEntries[0].imageUrl);
    setReferenceEntries((prev) => [...prev, ...newEntries]);
  }, [config.emptyInputMessage, getInputText, selectedLLMId, selectedImageId, style]);

  /** 表单页：编辑 prompt 后重新生成参考图（无需已保存任务） */
  const handleRegenerateFormRef = useCallback(async (refIndex: number, prompt: string) => {
    const { imageConfig } = getStoredRequestConfigs(
      selectedLLMId ?? undefined,
      selectedImageId ?? undefined,
    );
    if (!imageConfig) throw new Error("请先配置文生图 API");

    const adapter = getImageAdapter(imageConfig);
    const imageUrl = await adapter.generate(prompt, style);
    const base64 = await urlToBase64(imageUrl);

    setReferenceEntries((prev) => {
      const updated = [...prev];
      const entry = { ...updated[refIndex] };

      // 归档旧版本（避免重复存储相同图片）
      const lastVersion = entry.versions[entry.versions.length - 1];
      if (!lastVersion || lastVersion.imageUrl !== entry.imageUrl) {
        entry.versions = [...entry.versions, { imageUrl: entry.imageUrl, createdAt: Date.now() }];
      }

      // 更新为新图片
      entry.imageUrl = base64;
      entry.prompt = prompt;
      entry.source = "ai";
      entry.versions = [...entry.versions, { imageUrl: base64, createdAt: Date.now() }];
      entry.activeVersionIndex = entry.versions.length - 1;

      updated[refIndex] = entry;
      return updated;
    });

    // 同步旧版字段
    setReferenceImages((prev) => {
      const updated = [...prev];
      updated[refIndex] = base64;
      return updated;
    });
    if (refIndex === 0) setReferenceImage(base64);
  }, [selectedLLMId, selectedImageId, style]);

  /** 表单页：切换参考图版本 */
  const handleFormRefVersionChange = useCallback((refIndex: number, versionIndex: number) => {
    setReferenceEntries((prev) => {
      const updated = [...prev];
      const entry = { ...updated[refIndex] };
      if (versionIndex < 0 || versionIndex >= entry.versions.length) return prev;

      const newImageUrl = entry.versions[versionIndex].imageUrl;
      entry.imageUrl = newImageUrl;
      entry.activeVersionIndex = versionIndex;
      updated[refIndex] = entry;

      // 同步旧版字段（在同一个 updater 中计算后调用）
      setReferenceImages((imgs) => {
        const updatedImgs = [...imgs];
        updatedImgs[refIndex] = newImageUrl;
        return updatedImgs;
      });
      if (refIndex === 0) setReferenceImage(newImageUrl);

      return updated;
    });
  }, []);

  const normalizedCompanionStyle = stylePairingMode === "single" ? undefined : companionStyle;
  const preflightInput = useMemo(() => ({
    selectedLLMId, selectedImageId, panelCount, customPanelCount,
    maxPanelCount: config.maxPanelCount ?? 30,
    style, companionStyle: normalizedCompanionStyle, stylePairingMode,
    preset: buildGenerationSnapshot(selectedPresetId, { ...advancedSettings, style, companionStyle: normalizedCompanionStyle, stylePairingMode }),
  }), [selectedLLMId, selectedImageId, panelCount, customPanelCount, config.maxPanelCount, selectedPresetId, advancedSettings, style, normalizedCompanionStyle, stylePairingMode]);
  const preflight = buildCreationPreflight({ ...preflightInput, config: configSnapshot.config, syncStatus: configSnapshot.syncStatus });

  const handleSubmit = useCallback(async (
    inputText: string,
    extraPayload?: Partial<GenerateRequest>,
  ) => {
    if (submissionPending.current) return;
    if (!inputText.trim()) {
      setError(config.emptyInputMessage);
      return;
    }
    const current = getStoredConfigSnapshot();
    const checked = buildCreationPreflight({ ...preflightInput, config: current.config, syncStatus: current.syncStatus });
    if (!checked.canSubmit) { setError(checked.errors.join(" ")); return; }
    submissionPending.current = true;

    setIsLoading(true);
    setError("");

    try {
      const storedConfigs = current.config;
      const { llmConfig, imageConfig } = getStoredRequestConfigs(
        selectedLLMId ?? undefined,
        selectedImageId ?? undefined,
      );
      const finalPanelCount = checked.panelCount;

      const payload: GenerateRequest = {
        ...extraPayload,
        topic: inputText,
        style,
        companionStyle: normalizedCompanionStyle,
        stylePairingMode,
        contentType: config.contentType,
        seriesId: config.seriesId,
        quality,
        difficulty,
        allowGuideCharacter,
        presetSnapshot: preflightInput.preset,
      };

      if (finalPanelCount !== null && finalPanelCount > 0) {
        payload.panelCount = finalPanelCount;
      }
      payload.llmConfigId = selectedLLMId ?? storedConfigs.activeLLMId ?? undefined;
      payload.imageConfigId = selectedImageId ?? storedConfigs.activeImageId ?? undefined;
      if (llmConfig) payload.llmConfig = llmConfig;
      if (imageConfig) payload.imageConfig = imageConfig;
      if (referenceImage) {
        payload.referenceImage = referenceImage;
        payload.controlMode = controlMode;
      }
      if (referenceImages.length > 0) {
        payload.referenceImages = referenceImages;
      }
      if (referenceEntries.length > 0) {
        payload.referenceEntries = referenceEntries;
      }
      if (selectedCharacterIds.length > 0) {
        payload.characterIds = selectedCharacterIds;
      }

      const taskId = await startGeneration(payload);
      clearDraft();
      router.push(`/result/${taskId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败，请重试");
      setIsLoading(false);
      submissionPending.current = false;
    }
  }, [
    clearDraft,
    config.contentType,
    config.emptyInputMessage,
    config.seriesId,
    preflightInput,
    controlMode,
    allowGuideCharacter,
    difficulty,
    quality,
    referenceEntries,
    referenceImage,
    referenceImages,
    router,
    selectedCharacterIds,
    selectedImageId,
    selectedLLMId,
    normalizedCompanionStyle,
    stylePairingMode,
    style,
  ]);

  return {
    router, configStatus, preflight, effectivePreset: preflightInput.preset,
    style, setStyle, companionStyle, setCompanionStyle, stylePairingMode, setStylePairingMode,
    panelCount, setPanelCount,
    customPanelCount, setCustomPanelCount,
    isLoading, error, setError,
    selectedLLMId, setSelectedLLMId,
    selectedImageId, setSelectedImageId,
    selectedPresetId, setSelectedPresetId,
    advancedSettings, setAdvancedSettings,
    quality, setQuality,
    difficulty, setDifficulty,
    showGuideCharacterToggle: config.showGuideCharacterToggle ?? false,
    allowGuideCharacter, setAllowGuideCharacter,
    referenceImage, setReferenceImage,
    referenceImages, setReferenceImages,
    referenceLabels, setReferenceLabels,
    controlMode, setControlMode,
    referenceEntries, setReferenceEntries,
    genMode, setGenMode,
    selectedCharacterIds, setSelectedCharacterIds,
    handleCharacterSelection,
    handleAIGenerateReference,
    handleAIGenerateCharacters,
    handleRegenerateFormRef,
    handleFormRefVersionChange,
    handleSubmit,
    getDraftInputText,
    clearDraft,
  };
}
