import { describe, expect, it } from 'vitest';
import {
  buildLegacyRelevanceUserPrompt,
  readRelevanceResult,
  relevanceDisposition,
} from '../../../supabase/functions/marketplace-relevance/decision';
import { patchMarketplaceSensitivityPrompt } from '../../../scripts/lib/marketplace-sensitivity-patches.mjs';
const base = {
  queer_relevant: true,
  confidence: 0.9,
  reasoning: 'Explicit queer cultural subject',
  suggested_tags: ['books'],
  sensitivity_flags: [],
};
describe('marketplace sensitivity contract', () => {
  it('defines exact enum values and allows empty flags', () => {
    const prompt = buildLegacyRelevanceUserPrompt({
      title: 'Queer memoir',
      description: 'Public book description',
    });
    const line = prompt
      .split('\n')
      .find((line) => line.startsWith('Return one JSON object matching this schema: '))!;
    const schema = JSON.parse(line.slice(line.indexOf('{')));
    expect(schema.properties.sensitivity_flags).toMatchObject({
      type: 'array',
      items: {
        required: ['category', 'confidence', 'severity', 'indicators'],
        properties: {
          category: { enum: ['legal', 'medical', 'nsfw'] },
          severity: { enum: ['low', 'medium', 'high'] },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
        },
      },
    });
    expect(prompt).toContain('empty sensitivity_flags array');
    expect(prompt).not.toContain('legal|medical|nsfw');
  });
  it('keeps public product data structurally separate and bounds description', () => {
    const prompt = buildLegacyRelevanceUserPrompt({
      title: 'Title "quoted"',
      description: 'x'.repeat(1200),
    });
    const line = prompt.split('\n').find((line) => line.startsWith('Product data: '))!;
    const product = JSON.parse(line.slice('Product data: '.length));
    expect(product.title).toBe('Title "quoted"');
    expect(product.description).toHaveLength(800);
  });
  it('accepts no flags without inventing sensitivity', () => {
    expect(readRelevanceResult(base).sensitivity_flags).toEqual([]);
    expect(relevanceDisposition(readRelevanceResult(base), 0.5)).toBe('approve');
  });
  it('preserves valid high sensitivity and routes it to review', () => {
    const flags = [
      {
        category: 'legal',
        confidence: 0.95,
        severity: 'high',
        indicators: ['jurisdiction-specific asylum entitlement'],
      },
    ];
    const result = readRelevanceResult({ ...base, sensitivity_flags: flags });
    expect(result.sensitivity_flags).toEqual(flags);
    expect(relevanceDisposition(result, 0.5)).toBe('review');
  });
  it.each(
    [
      null,
      {},
      [{ category: 'legal|medical|nsfw', confidence: 0.9, severity: 'high', indicators: [] }],
      [{ category: 'legal', confidence: '0.9', severity: 'high', indicators: [] }],
      [{ category: 'legal', confidence: 1.1, severity: 'high', indicators: [] }],
      [{ category: 'legal', confidence: 0.9, severity: 'low|medium|high', indicators: [] }],
      [{ category: 'legal', confidence: 0.9, severity: 'high', indicators: 'asylum' }],
    ].map((flags) => ({ flags })),
  )('rejects malformed flags: $flags', ({ flags }) => {
    expect(() => readRelevanceResult({ ...base, sensitivity_flags: flags })).toThrow(
      'Invalid relevance sensitivity judgments',
    );
  });
  it('retains negative answers and uncertainty routing', () => {
    expect(relevanceDisposition(readRelevanceResult({ ...base, queer_relevant: false }), 0.5)).toBe(
      'reject',
    );
    expect(relevanceDisposition(readRelevanceResult({ ...base, confidence: 0.2 }), 0.5)).toBe(
      'review',
    );
    expect(() => readRelevanceResult({ ...base, queer_relevant: 'true' })).toThrow();
  });
  it('patches the deployed entry without changing provider or budget configuration', () => {
    const source = `import { readRelevanceResult, relevanceDisposition, type RelevanceResult } from './decision.ts'\n  const userPrompt = \`Product: old format\`\n  const ctrl = new AbortController()\n    const previews: unknown[] = []\n        if (dryRun) continue\n return { jev_previews: previews, daily_cap: dailyCap }`;
    const patched = patchMarketplaceSensitivityPrompt(source);
    expect(patched).toContain('buildLegacyRelevanceUserPrompt(item)');
    expect(patched).toContain('legacy_previews: legacyPreviews');
    expect(patched).toContain('daily_cap: dailyCap');
    expect(() => patchMarketplaceSensitivityPrompt('unknown deployment')).toThrow();
  });
});
