import { describe, expect, it } from 'vitest';
import { getFieldGroupLabel, getFieldGroups } from '@/config/contentTypes';
import { guideContentType } from '../guide';
import { unifiedTagsContentType } from '../tag';

const helpTexts = (fields: { helpText?: string; label: string }[]) =>
  fields.map((f) => `${f.label} ${f.helpText ?? ''}`).join('\n');

describe('guide editor tasks', () => {
  it('gives Picks its own tab and puts Sections beside the writing', () => {
    const panels = Object.fromEntries(
      (guideContentType.extraPanels ?? []).map((p) => [p.id, p.group]),
    );
    expect(panels.picks).toBe('relationships');
    expect(panels.sections).toBe('details');
    expect(getFieldGroups('guides')).toContain('relationships');
    expect(getFieldGroupLabel('guides', 'relationships')).toBe('Picks');
    expect(getFieldGroupLabel('guides', 'details')).toBe('Writing');
  });

  it('explains fields without storage or schema jargon', () => {
    const text = helpTexts(guideContentType.fields);
    expect(text).not.toMatch(/free slug|curated rail|UUID|review cadence|\bdek\b|entity type/i);
  });
});

describe('tag editor tasks', () => {
  it('says where each of the three texts appears', () => {
    const byName = Object.fromEntries(unifiedTagsContentType.fields.map((f) => [f.name, f]));
    expect(byName.description.helpText).toMatch(/opening definition/i);
    expect(byName.short_description.helpText).toMatch(/glossary cards/i);
    expect(byName.long_description.helpText).toMatch(/body/i);
  });

  it('groups meaning, taxonomy and references as separate tabs', () => {
    expect(getFieldGroups('unified_tags')).toEqual([
      'basic',
      'media',
      'relationships',
      'external',
      'details',
    ]);
    const panels = Object.fromEntries(
      (unifiedTagsContentType.extraPanels ?? []).map((p) => [p.id, p.group]),
    );
    expect(panels).toEqual({
      photo: 'media',
      'editorial-sources': 'external',
      'legal-sources': 'external',
      aliases: 'relationships',
      'medical-codes': 'external',
    });
  });
});
