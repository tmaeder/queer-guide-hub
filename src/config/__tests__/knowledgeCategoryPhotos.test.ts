import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '../knowledgeCategoryPhotos';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '../knowledgeEditorial';
import { ARTICLE_PHOTOS, OBSERVANCE_PHOTOS } from '../knowledgeArticlePhotos';
import { KNOWLEDGE_TOPIC_MEDIA } from '../knowledgeTopicMedia';

const pendingRights = [
  'ableism',
  'accountability',
  'bodyguard',
  'clothing',
  'coven',
  'gender-neutral',
  'gender-studies',
  'menopause',
  'mental-illness',
  'motivation',
  'rainbow-washing',
  'stigma',
  'violence-prevention',
  'intersex',
  'intersex-awareness-day',
  'bipoc',
  'chemsex',
  'doxxing',
  'gender',
  'gender-euphoria',
  'gender-fluid',
  'gender-identity',
  'humor',
  'inclusion',
  'leadership',
  'non-binary',
  'safe-space',
  'safe-word',
  'safety-planning',
  'sapphic',
  'sexual-orientation',
  'violence',
] as const;

describe('Knowledge article photos', () => {
  it('keeps unverified assets out of the public cover registry and candidate tree', () => {
    for (const slug of pendingRights) {
      expect(ARTICLE_PHOTOS[slug], slug).toBeUndefined();
      expect(OBSERVANCE_PHOTOS[slug], slug).toBeUndefined();
      expect(KNOWLEDGE_TOPIC_MEDIA[slug], slug).toBeUndefined();
      expect(existsSync(`public/images/knowledge/articles/${slug}.webp`), slug).toBe(false);
    }
    expect(Object.keys(ARTICLE_PHOTOS).length + Object.keys(OBSERVANCE_PHOTOS).length).toBe(25);
  });
  it('keeps each cover distinct from other articles and section headers', () => {
    const sections = [
      ...Object.values(KNOWLEDGE_CATEGORY_PHOTOS),
      ...Object.values(KNOWLEDGE_PHOTOS_BY_SECTION),
    ];
    const sources = new Set([
      ...sections.map((p) => p.source),
      ...Object.values(KNOWLEDGE_TOPIC_MEDIA).map((p) => p.source),
    ]);
    const files = new Set(sections.map((p) => p.file));
    for (const photo of [...Object.values(ARTICLE_PHOTOS), ...Object.values(OBSERVANCE_PHOTOS)]) {
      expect(photo).toBeDefined();
      if (!photo) continue;
      expect(photo.alt).toBeTruthy();
      expect(photo.credit.trim()).toBeTruthy();
      expect(photo.credit.endsWith(' · WebP rendition')).toBe(true);
      // This is a source/credit shape check, not proof of per-item rights.
      const source = new URL(photo.source);
      expect(source.protocol).toBe('https:');
      expect(source.username || source.password || source.port).toBe('');
      if (source.hostname === 'www.pexels.com') {
        expect(source.pathname).toMatch(/^\/photo\/(?:[^/]+-)?\d+\/$/);
        expect(photo.credit).toContain('Pexels');
      } else if (source.hostname === 'unsplash.com') {
        expect(source.pathname).toMatch(/^\/photos\/[A-Za-z0-9_-]+$/);
        expect(photo.credit).toContain('Unsplash');
      } else {
        expect(['commons.wikimedia.org', 'www.flickr.com']).toContain(source.hostname);
        expect(photo.license).toBeTruthy();
        expect(photo.licenseUrl).toMatch(
          /^https:\/\/creativecommons\.org\/(?:licenses\/|publicdomain\/mark\/)/,
        );
      }
      expect(sources.has(photo.source), photo.source).toBe(false);
      expect(files.has(photo.file), photo.file).toBe(false);
      expect(existsSync(`public/images/knowledge/${photo.file}.webp`), photo.file).toBe(true);
      sources.add(photo.source);
      files.add(photo.file);
    }
  });
  it('covers every currently approved awareness day and month', () => {
    for (const slug of [
      'bi-visibility-day',
      'coming-out-day',
      'idahobit',
      'lesbian-visibility-day',
      'lgbt-history-month',
      'pride-month',
      'spirit-day',
      'stonewall-anniversary',
      'transgender-day-of-remembrance',
      'transgender-day-of-visibility',
      'world-aids-day',
      'zero-discrimination-day',
    ]) {
      expect(OBSERVANCE_PHOTOS[slug], slug).toBeDefined();
    }
  });
  it('keeps mismatched images off sensitive terms', () => {
    for (const slug of [
      'sti-guide',
      'strap-on',
      'shibari',
      'harness',
      'sexual-response-cycle',
      'masturbation',
    ]) {
      expect(KNOWLEDGE_TOPIC_MEDIA[slug], slug).toBeUndefined();
      expect(ARTICLE_PHOTOS[slug], slug).toBeUndefined();
    }
  });
});
