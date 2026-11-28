import { describe, expect, it } from 'vitest';
import { communityGroupsContentType } from '../group';
import { personalityContentType } from '../personality';
import { milestoneContentType } from '../milestone';
import type { ContentTypeConfig } from '@/types/cms';

const field = (type: ContentTypeConfig, name: string) => {
  const f = type.fields.find((x) => x.name === name);
  if (!f) throw new Error(`missing field ${name}`);
  return f;
};

describe('task-shaped editors', () => {
  it('groups keep privacy, join policy and rules in one membership tab', () => {
    expect(field(communityGroupsContentType, 'is_private').group).toBe('settings');
    expect(field(communityGroupsContentType, 'rules').group).toBe('settings');
    expect(communityGroupsContentType.fieldGroupLabels?.settings).toBe('Membership & rules');
    // Membership privacy must not read as page publishing.
    expect(field(communityGroupsContentType, 'is_private').helpText).toMatch(/not page publishing/);
  });

  it('personalities explain profession vs activities with examples, not storage', () => {
    const roles = field(personalityContentType, 'roles');
    expect(roles.helpText).not.toMatch(/slug/i);
    expect(roles.helpText).toMatch(/Novelist/);
    expect(field(personalityContentType, 'profession').group).toBe(roles.group);
    expect(field(personalityContentType, 'birth_date').group).toBe('location');
    expect(personalityContentType.fieldGroupLabels).toMatchObject({
      basic: 'Identity & biography',
      location: 'Life facts',
      details: 'Work & connections',
    });
    // Every group in use has a task name and an order slot.
    const used = new Set(
      personalityContentType.fields.filter((f) => !f.hidden).map((f) => f.group),
    );
    for (const g of used) {
      expect(personalityContentType.fieldGroupOrder).toContain(g);
      expect(personalityContentType.fieldGroupLabels?.[g!]).toBeTruthy();
    }
  });

  it('milestones show what a precision displays and disclose the end-date precision', () => {
    const precision = field(milestoneContentType, 'date_precision');
    expect(precision.options?.find((o) => o.value === 'year')?.label).toMatch(/1007/);
    const endPrecision = field(milestoneContentType, 'date_end_precision');
    expect(endPrecision.visibleWhen?.({ date_end: null })).toBe(false);
    expect(endPrecision.visibleWhen?.({ date_end: '1945-01-01' })).toBe(true);
    expect(field(milestoneContentType, 'review_status').label).toBe('Fact review');
    expect(field(milestoneContentType, 'status').label).toBe('Publication');
    expect(milestoneContentType.extraPanels?.[0].group).toBe(
      field(milestoneContentType, 'sources').group,
    );
  });
});
