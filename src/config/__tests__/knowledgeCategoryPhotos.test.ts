import { describe, expect, it } from 'vitest';
import {
  KNOWLEDGE_CATEGORY_PHOTOS,
  NO_CATEGORY_PHOTO_ON_TERMS,
  showsCategoryPhotoOnTerm,
} from '../knowledgeCategoryPhotos';
import { SEX_RELATIONSHIP_ARTICLE_PHOTOS } from '@/lib/sexRelationshipPhotos';
import { KNOWLEDGE_TOPIC_MEDIA } from '../knowledgeTopicMedia';

describe('category photos on term pages', () => {
  it('names only categories that have a photo to withhold', () => {
    for (const slug of NO_CATEGORY_PHOTO_ON_TERMS) {
      expect(KNOWLEDGE_CATEGORY_PHOTOS[slug], slug).toBeDefined();
    }
  });

  it('withholds the category photo on sex, kink, health and drug terms', () => {
    for (const slug of ['sexual-health', 'substances-harm-reduction', 'bdsm-power-exchange']) {
      expect(showsCategoryPhotoOnTerm(slug, false)).toBe(false);
    }
  });

  it('withholds it on any adult term, whatever its category', () => {
    expect(showsCategoryPhotoOnTerm('slang-terminology', true)).toBe(false);
  });

  it('keeps it elsewhere', () => {
    expect(showsCategoryPhotoOnTerm('drag-performance', false)).toBe(true);
    expect(showsCategoryPhotoOnTerm(undefined, false)).toBe(true);
  });
});

describe('removed mismatched term photos', () => {
  // Each showed something other than its term (a banana on the STI guide, a
  // hair braid on shibari, a shoe on strap-on, light stripes on harness).
  const removed = [
    'sti-guide',
    'strap-on',
    'shibari',
    'harness',
    'sexual-response-cycle',
    'masturbation',
  ];
  it('has no term photo and no generic fallback for them', () => {
    for (const slug of removed) {
      expect(Object.prototype.hasOwnProperty.call(KNOWLEDGE_TOPIC_MEDIA, slug), slug).toBe(false);
    }
    for (const slug of ['sti-guide', 'sexual-response-cycle', 'masturbation']) {
      expect(
        Object.prototype.hasOwnProperty.call(SEX_RELATIONSHIP_ARTICLE_PHOTOS, slug),
        slug,
      ).toBe(false);
    }
  });
});
