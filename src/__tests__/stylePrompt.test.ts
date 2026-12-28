import { describe, expect, it } from 'vitest';
import { getStyleModifier } from '@/lib/config/styles';
import { resolvePanelStyle } from '@/lib/config/stylePairing';
import { buildImageStylePrompt } from '@/lib/imageGen/stylePrompt';
import { stripEmbeddedStyleGuidance } from '@/lib/config/styleStrategy';
import type { ComicScript } from '@/lib/types';

const rewrittenInk = 'best quality, Chinese traditional ink wash painting, subtle sumi-e brushwork, five-tone ink gradients from deep black to pale gray, elegant calligraphic brush strokes, atmospheric ink mist perspective';

function makeScript(): ComicScript {
  return {
    title: 'test',
    topic: 'test',
    style: 'inkwash',
    companionStyle: 'pixel',
    stylePairingMode: 'contrast',
    panels: Array.from({ length: 4 }, (_, index) => ({
      id: index + 1,
      scene: 'river crossing',
      dialogue: '',
      imagePrompt: `[Yu: wearing a woven robe, carrying a wooden shovel] guiding workers across a river, ${rewrittenInk}, medium water-level shot`,
      status: 'pending' as const,
    })),
  };
}

describe('final image style prompts', () => {
  it('replaces a rewritten primary bundle with exactly one canonical modifier', () => {
    const prompt = buildImageStylePrompt(`river, ${rewrittenInk}`, 'inkwash');
    expect(prompt.split(getStyleModifier('inkwash'))).toHaveLength(2);
    expect(prompt.match(/ink wash painting/g)).toHaveLength(1);
    expect(prompt).not.toContain('subtle sumi-e');
  });

  it('keeps the selected contrast style as the only primary medium', () => {
    const script = makeScript();
    const result = resolvePanelStyle(script, 2);
    const prompt = buildImageStylePrompt(script.panels[2].imagePrompt, result.activeStyle);
    expect(prompt).toContain(getStyleModifier('pixel'));
    expect(prompt).not.toContain('ink wash painting');
    expect(prompt).not.toContain('ink mist perspective');
    expect(prompt).toContain('[Yu: wearing a woven robe, carrying a wooden shovel]');
    expect(prompt).toContain('medium water-level shot');
  });

  it('uses an explicit panel override ahead of global contrast scheduling', () => {
    const script = makeScript();
    script.panels[2].styleOverride = 'noir';
    const result = resolvePanelStyle(script, 2);
    const prompt = buildImageStylePrompt(script.panels[2].imagePrompt, result.activeStyle);
    expect(prompt).toContain(getStyleModifier('noir'));
    expect(prompt).not.toContain('pixel art illustration');
    expect(prompt).not.toContain('ink wash painting');
  });

  it('preserves isolated art objects and ordinary scene details', () => {
    const prompt = 'close-up of a watercolor painting, a crayon seller wearing a Chinese-style robe, rough paper texture on a desk';
    expect(stripEmbeddedStyleGuidance(prompt)).toBe(prompt);
  });
});
