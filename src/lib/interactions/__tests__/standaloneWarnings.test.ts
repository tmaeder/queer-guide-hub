import { describe, expect, it } from 'vitest';
import { STANDALONE_WARNINGS, standaloneWarning } from '../standaloneWarnings';
import { SUBSTANCE_CLASS } from '../substanceClasses';

describe('standalone warnings', () => {
  it('only names substances that are on the chart', () => {
    for (const slug of Object.keys(STANDALONE_WARNINGS)) {
      expect(SUBSTANCE_CLASS[slug], slug).toBeDefined();
    }
  });

  it('every warning has text and an https source', () => {
    for (const [slug, w] of Object.entries(STANDALONE_WARNINGS)) {
      expect(w.text.length, slug).toBeGreaterThan(20);
      expect(w.source, slug).toBeTruthy();
      expect(w.url, slug).toMatch(/^https:\/\//);
    }
  });

  it('warns for GHB and not for LSD (FRANK states no standalone death risk for LSD)', () => {
    expect(standaloneWarning('ghb')?.text).toMatch(/overdose/i);
    expect(standaloneWarning('lsd')).toBeUndefined();
  });
});
