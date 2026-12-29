import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '../knowledgeCategoryPhotos';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '../knowledgeEditorial';
import { ARTICLE_PHOTOS, OBSERVANCE_PHOTOS } from '../knowledgeArticlePhotos';
import { KNOWLEDGE_TOPIC_MEDIA } from '../knowledgeTopicMedia';

function sourceId(source: string) {
  const url = new URL(source);
  const path = decodeURIComponent(url.pathname).replace(/\/$/, '');
  if (url.hostname.endsWith('pexels.com')) return 'pexels:' + path.match(/\d+$/)?.[0];
  if (url.hostname.endsWith('unsplash.com')) return 'unsplash:' + path.slice(-11);
  return url.hostname + path;
}

describe('Knowledge article photos', () => {
  it('keeps each cover distinct from other articles and section headers', () => {
    const sections = [
      ...Object.values(KNOWLEDGE_CATEGORY_PHOTOS),
      ...Object.values(KNOWLEDGE_PHOTOS_BY_SECTION),
    ];
    const sources = new Set([
      ...sections.map((p) => sourceId(p.source)),
      ...Object.values(KNOWLEDGE_TOPIC_MEDIA).map((p) => sourceId(p.source)),
    ]);
    const files = new Set(sections.map((p) => p.file));
    const fingerprints = new Set<string>();
    for (const photo of [...Object.values(ARTICLE_PHOTOS), ...Object.values(OBSERVANCE_PHOTOS)]) {
      expect(photo).toBeDefined();
      if (!photo) continue;
      expect(photo.alt).toBeTruthy();
      expect(photo.credit).toBeTruthy();
      expect(sources.has(sourceId(photo.source)), photo.source).toBe(false);
      expect(files.has(photo.file), photo.file).toBe(false);
      const bytes = readFileSync(`public/images/knowledge/${photo.file}.webp`);
      const fingerprint = createHash('sha256').update(bytes).digest('hex');
      expect(fingerprints.has(fingerprint), photo.file).toBe(false);
      fingerprints.add(fingerprint);
      sources.add(sourceId(photo.source));
      files.add(photo.file);
    }
  });
  it('covers every current awareness day and month', () => {
    for (const slug of [
      'bi-visibility-day',
      'coming-out-day',
      'idahobit',
      'intersex-awareness-day',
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
  it('uses a photograph of the actual equipment for strap-on', () => {
    expect(ARTICLE_PHOTOS['strap-on']?.source).toContain('2-strap_harness');
  });
  it('keeps mismatched images off sensitive terms', () => {
    for (const slug of [
      'sti-guide',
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
