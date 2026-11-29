import { describe, it, expect } from 'vitest';
import {
  submissionRegistry,
  submissionTypes,
  primarySubmissionTypes,
  moreSubmissionTypes,
  getSubmissionType,
} from '../submissionRegistry';
import { getContentType } from '../contentTypes';

describe('submissionRegistry', () => {
  it('exposes every supported content type', () => {
    // `feedback` and `place` are deliberately absent — see the comments in
    // submissionRegistry.ts. Both named content types whose fields did not
    // resolve, so both rendered fieldless forms that submitted `data: {}`.
    expect(Object.keys(submissionRegistry).sort()).toEqual([
      'event',
      'hotel',
      'news',
      'personality',
      'product',
      'tag',
      'venue',
    ]);
  });

  it.each(Object.entries(submissionRegistry))(
    '%s config has id matching key, label, steps',
    (key, config) => {
      expect(config.id).toBe(key);
      expect(typeof config.label).toBe('string');
      expect(config.steps.length).toBeGreaterThan(0);
      for (const step of config.steps) {
        expect(typeof step.id).toBe('string');
        expect(Array.isArray(step.fields)).toBe(true);
        expect(step.fields.length).toBeGreaterThan(0);
      }
    },
  );

  it('hotel submission defaults category to hotel and targets venues table', () => {
    const hotel = submissionRegistry.hotel;
    expect(hotel.targetTable).toBe('venues');
    expect(hotel.defaults?.category).toBe('hotel');
  });

  /**
   * The guard that was missing, and the defect it would have caught.
   *
   * `place` declared `contentType: 'places'`, which is not a key in
   * `contentTypeRegistry`. Nothing threw: `resolveFields` (SubmitForm) and
   * `fieldsFor` (buildSubmissionSchema) both return `[]` for an unknown
   * content type, so the form rendered its heading over ZERO inputs and
   * submitted `data: {}`. The e2e asserted only the heading, and the test
   * above only asserts that a step NAMES fields — not that those names
   * resolve to anything. Both passed for the whole life of the bug.
   *
   * This guard's first run found a SECOND live instance immediately:
   * `feedback` resolved 0 of its 4 named fields for the same reason. Both are
   * now removed, so there is no exception list here — any type that cannot
   * resolve a field is a defect, not a special case.
   */
  it('every type resolves to a real content type with real fields', () => {
    for (const [key, config] of Object.entries(submissionRegistry)) {
      const contentConfig = getContentType(config.contentType);
      expect(contentConfig, `${key} names content type "${config.contentType}"`).toBeDefined();

      const available = new Set((contentConfig?.fields ?? []).map((f) => f.name));
      expect(available.size, `${key} content type exposes no fields`).toBeGreaterThan(0);

      const named = config.steps.flatMap((s) => s.fields);
      const resolved = named.filter((n) => available.has(n));
      expect(resolved.length, `${key} resolves none of its ${named.length} named fields`).toBeGreaterThan(0);
    }
  });
});

describe('submissionTypes ordered list', () => {
  it('covers the registry except hotel (folded into venue on the hub)', () => {
    const setA = new Set(submissionTypes.map((t) => t.id));
    const setB = new Set(Object.keys(submissionRegistry));
    setB.delete('hotel');
    expect(setA).toEqual(setB);
  });

  it('does not surface hotel as its own hub card', () => {
    expect(submissionTypes.map((t) => t.id)).not.toContain('hotel');
  });

  it('every type declares a group, split into primary + more', () => {
    for (const t of submissionTypes) {
      expect(t.group === 'primary' || t.group === 'more').toBe(true);
    }
    expect(primarySubmissionTypes.map((t) => t.id)).toEqual(['event', 'venue', 'product']);
    expect(moreSubmissionTypes.every((t) => t.group === 'more')).toBe(true);
    expect(primarySubmissionTypes.length + moreSubmissionTypes.length).toBe(submissionTypes.length);
  });
});

describe('getSubmissionType', () => {
  it('returns the config for a known id', () => {
    expect(getSubmissionType('venue')?.label).toBe('Venue');
  });

  it('returns undefined for unknown id', () => {
    expect(getSubmissionType('unknown')).toBeUndefined();
  });
});
