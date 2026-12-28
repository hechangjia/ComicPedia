import { describe, expect, it } from 'vitest';
import { detectStyleConflicts, getComplementaryStyles, recommendStyles, createStyleStrategy } from '@/lib/config/styleStrategy';

describe('style strategy', () => {
  it('recommends content styles in configured priority order with fallback', () => {
    expect(recommendStyles('science').slice(0, 3)).toEqual(['flat', 'infographic', 'cartoon']);
    expect(recommendStyles('unknown-content').length).toBeGreaterThan(0);
    expect(recommendStyles('science', { exclude: ['flat'] })[0]).toBe('infographic');
  });

  it('returns deterministic complementary styles and excludes the primary style', () => {
    expect(getComplementaryStyles('inkwash')).toEqual(['watercolor', 'lianhuanhua', 'sketch']);
    expect(getComplementaryStyles('anime', { limit: 2 })).toEqual(['chibi', 'cartoon']);
  });

  it('detects style conflicts from negative prompt terms and style metadata', () => {
    const result = detectStyleConflicts('inkwash', 'bright saturated colors, anime character, mountain');
    expect(result.hasConflict).toBe(true);
    expect(result.conflicts).toEqual(expect.arrayContaining(['bright saturated colors', 'anime']));
    expect(result.cleanedPrompt).not.toMatch(/bright saturated colors|anime/i);
  });

  it('creates stable strategy for form and prompt consumers', () => {
    const a = createStyleStrategy({ contentType: 'poetry', preferredStyle: 'watercolor', prompt: 'forest' });
    const b = createStyleStrategy({ contentType: 'poetry', preferredStyle: 'watercolor', prompt: 'forest' });
    expect(a).toEqual(b);
    expect(a.primary).toBe('watercolor');
    expect(a.recommended).toContain('inkwash');
    expect(a.complementary).toContain('inkwash');
    expect(a.prompt).toContain('forest');
    expect(a.prompt).toContain('traditional watercolor painting');
  });
});

it('preserves larger words containing negative terms', () => {
  expect(detectStyleConflicts('inkwash', 'animated character and animal habitat').cleanedPrompt).toBe('animated character and animal habitat');
});

it('removes a rewritten style modifier bundle while preserving scene clauses', async () => {
  const { stripEmbeddedStyleGuidance } = await import('@/lib/config/styleStrategy');
  const prompt = 'hero raising a bronze sword, best quality, Chinese traditional ink wash painting, masterful sumi-e brushwork, five-tone ink gradients from deep black to pale gray, atmospheric ink mist perspective, mountain pass at dawn';
  const cleaned = stripEmbeddedStyleGuidance(prompt);
  expect(cleaned).toContain('hero raising a bronze sword');
  expect(cleaned).toContain('mountain pass at dawn');
  expect(cleaned).not.toContain('sumi-e');
  expect(cleaned).not.toContain('five-tone ink gradients');
});
