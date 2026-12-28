import { describe, expect, it } from 'vitest';
import { resolvePanelStyle, resolveStylePairing, shouldUseContrast, stripStyleModifiers } from '@/lib/config/stylePairing';
import { getStyleModifier } from '@/lib/config/styles';

describe('style pairing', () => {
  it('uses supporting companion while retaining primary style guidance', () => {
    const result = resolveStylePairing({ style: 'inkwash', companionStyle: 'watercolor', stylePairingMode: 'supporting' });
    expect(result.useCompanion).toBe(true);
    expect(result.activeStyle).toBe('inkwash');
    expect(result.guidance).toContain('Supporting accent style');
  });
  it('activates contrast only around the turning point and for a single panel', () => {
    expect(shouldUseContrast(0, 1)).toBe(true);
    expect(shouldUseContrast(0, 6)).toBe(false);
    expect(shouldUseContrast(3, 6)).toBe(true);
    expect(shouldUseContrast(5, 6)).toBe(false);
    expect(resolveStylePairing({ style: 'inkwash', companionStyle: 'pixel', stylePairingMode: 'contrast', panelIndex: 0, totalPanels: 6 }).useCompanion).toBe(false);
  });
});

it('uses exactly one contrast panel for every positive count', () => {
  for (let total = 1; total <= 12; total++) {
    const active = Array.from({ length: total }, (_, index) => shouldUseContrast(index, total));
    expect(active.filter(Boolean)).toHaveLength(1);
    expect(active[Math.floor(total / 2)]).toBe(true);
  }
});

it('resolves panel overrides before contrast and strips legacy modifiers safely', () => {
  const script = { style: 'inkwash' as const, companionStyle: 'pixel' as const, stylePairingMode: 'contrast' as const, panels: [{ id: 1, scene: '', dialogue: '', imagePrompt: '', status: 'pending' as const, styleOverride: 'storybook' as const }, { id: 2, scene: '', dialogue: '', imagePrompt: '', status: 'pending' as const }] };
  expect(resolvePanelStyle(script, 0).activeStyle).toBe('storybook');
  expect(resolvePanelStyle({ ...script, panels: script.panels.map((panel) => ({ ...panel, styleOverride: undefined })) }, 1).activeStyle).toBe('pixel');
  const prompt = `hero, ${getStyleModifier('inkwash')}, mountain`;
  expect(stripStyleModifiers(prompt)).toBe('hero, mountain');
});

it('builds whole-script guidance for supporting and contrast modes', async () => {
  const { resolveScriptStyleGuidance } = await import('@/lib/config/stylePairing');
  const supporting = resolveScriptStyleGuidance({ style: 'inkwash', companionStyle: 'watercolor', stylePairingMode: 'supporting', totalPanels: 8 });
  expect(supporting).toContain('Supporting accent style');
  expect(supporting).toContain('every panel');
  const contrast = resolveScriptStyleGuidance({ style: 'inkwash', companionStyle: 'pixel', stylePairingMode: 'contrast', totalPanels: 8 });
  expect(contrast).toContain('panel 5 of 8');
  expect(contrast).toContain('All other panels stay in the primary style');
});

it('removes modifiers containing punctuation and repeated modifiers without losing scene details', () => {
  const prompt = `a banana seller, ${getStyleModifier('banana')}, ${getStyleModifier('banana')}, stars and hearts in the sky`;
  expect(stripStyleModifiers(prompt)).toBe('a banana seller, stars and hearts in the sky');
});

it('leaves unspecified panel counts dynamic in whole-script contrast guidance', async () => {
  const { resolveScriptStyleGuidance } = await import('@/lib/config/stylePairing');
  const guidance = resolveScriptStyleGuidance({ style: 'inkwash', companionStyle: 'pixel', stylePairingMode: 'contrast' });
  expect(guidance).toContain('actual total panels');
  expect(guidance).not.toContain('panel 1 of 1');
});

it('removes known legacy style suffixes while preserving scene and costume content', () => {
  expect(stripStyleModifiers('hero in ancient Chinese-style robe, mountain, inkwash style, cinematic composition')).toBe('hero in ancient Chinese-style robe, mountain, cinematic composition');
  expect(stripStyleModifiers('paper cut style, forest, paperCut style')).toBe('forest');
});
