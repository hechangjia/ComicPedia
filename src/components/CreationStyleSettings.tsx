"use client";

import type { ContentFormState } from "@/hooks/useContentForm";
import type { ContentType } from "@/lib/types";
import { StyleSelector } from "./StyleSelector";
import { PanelCountSelector } from "./PanelCountSelector";

interface CreationStyleSettingsProps {
  form: ContentFormState;
  contentType: ContentType;
  recommendFor?: string;
  maxPanelCount?: number;
}

export function CreationStyleSettings({ form, contentType, recommendFor, maxPanelCount }: CreationStyleSettingsProps) {
  return (
    <div className="space-y-5">
      <StyleSelector
        value={form.style}
        onChange={form.setStyle}
        companionStyle={form.companionStyle}
        onCompanionChange={form.setCompanionStyle}
        pairingMode={form.stylePairingMode}
        onPairingModeChange={form.setStylePairingMode}
        disabled={form.isLoading}
        contentType={contentType}
        recommendFor={recommendFor}
        panelCount={form.preflight.panelCount}
      />
      <PanelCountSelector
        panelCount={form.panelCount}
        customPanelCount={form.customPanelCount}
        onPanelCountChange={form.setPanelCount}
        onCustomPanelCountChange={form.setCustomPanelCount}
        disabled={form.isLoading}
        max={maxPanelCount}
      />
    </div>
  );
}
