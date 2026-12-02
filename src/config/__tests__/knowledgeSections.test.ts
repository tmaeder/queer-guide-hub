import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_SECTIONS, knowledgeSectionForCategory } from '../knowledgeSections';
import { STATIC_ROUTE_BODY } from '../../../functions/_lib/routeBody';
import { STATIC_ROUTE_META } from '../../../functions/_lib/routeMeta';

describe('Knowledge structure', () => {
  it('accounts for all 54 audited categories exactly once across nine sections', () => {
    const categories = KNOWLEDGE_SECTIONS.flatMap((section) => section.categories);
    expect(KNOWLEDGE_SECTIONS).toHaveLength(9);
    expect(new Set(categories).size).toBe(54);
    expect(categories).toHaveLength(54);
  });

  it('combines relationships with sex and splits historical, legal and cultural topics', () => {
    expect(knowledgeSectionForCategory('family-chosen-family')?.id).toBe('sex-relationships');
    expect(knowledgeSectionForCategory('movements-milestones')?.id).toBe('history');
    expect(knowledgeSectionForCategory('legal-rights')?.id).toBe('rights');
    expect(knowledgeSectionForCategory('theory-scholarship')?.id).toBe('culture');
    expect(knowledgeSectionForCategory('support-services')?.id).toBe('safety');
    expect(knowledgeSectionForCategory('figures-icons')?.id).toBe('personalities');
  });

  it('exposes every section to crawlers and includes new routes in the static sitemap source', () => {
    for (const section of KNOWLEDGE_SECTIONS) {
      expect(STATIC_ROUTE_BODY['/tags'].links).toContainEqual({
        href: section.to,
        label: section.label,
      });
      expect(STATIC_ROUTE_META[section.to]).toBeDefined();
      expect(STATIC_ROUTE_BODY[section.to]).toBeDefined();
    }
    expect(STATIC_ROUTE_BODY['/knowledge/rights-society'].links).toContainEqual({
      href: '/tags/rights-by-country',
      label: 'Rights by country',
    });
  });
});
