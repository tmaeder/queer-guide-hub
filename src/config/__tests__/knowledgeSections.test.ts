import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '../knowledgeCategoryPhotos';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '../knowledgeEditorial';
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

  it('gives every category a distinct credited photograph separate from section heroes', () => {
    const categories = KNOWLEDGE_SECTIONS.flatMap((section) => section.categories);
    const photos = Object.values(KNOWLEDGE_CATEGORY_PHOTOS);
    const credits = JSON.parse(
      readFileSync(resolve('public/images/knowledge/categories/credits.json'), 'utf8'),
    ) as { category: string; sha256: string; source_url: string; license_url: string }[];
    expect(Object.keys(KNOWLEDGE_CATEGORY_PHOTOS).sort()).toEqual([...categories].sort());
    expect(new Set(photos.map((photo) => photo.source)).size).toBe(categories.length);
    expect(new Set(credits.map((credit) => credit.sha256)).size).toBe(categories.length);
    const sectionSources = new Set(
      Object.values(KNOWLEDGE_PHOTOS_BY_SECTION).map((photo) => photo.source),
    );
    for (const slug of categories) {
      const photo = KNOWLEDGE_CATEGORY_PHOTOS[slug];
      expect(photo.alt.length).toBeGreaterThan(15);
      expect(photo.credit.length).toBeGreaterThan(3);
      expect(sectionSources.has(photo.source)).toBe(false);
      const credit = credits.find((entry) => entry.category === slug)!;
      expect(credit.source_url).toBe(photo.source);
      expect(credit.license_url).toMatch(/^https:/);
      const bytes = readFileSync(resolve(`public/images/knowledge/${photo.file}.webp`));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(credit.sha256);
    }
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
