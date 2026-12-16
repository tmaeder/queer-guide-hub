import { describe, it, expect } from 'vitest';
import { newsArticleContentType, newsArticleFields } from '../news';
import { zodFromFields } from '@/lib/cms/zodFromFields';

const field = (name: string) => {
  const f = newsArticleFields.find((x) => x.name === name);
  if (!f) throw new Error(`no field ${name}`);
  return f;
};

describe('news article editor', () => {
  it('requires the source and source date for manual creation', () => {
    const schema = zodFromFields(newsArticleContentType);
    const article = {
      ...newsArticleContentType.defaults,
      title: 'Verification article',
      url: 'https://example.org/article',
      source_id: '00000000-0000-0000-0000-000000000001',
      published_at: '2026-12-16T12:00:00Z',
    };
    expect(schema.safeParse(article).success).toBe(true);
    expect(schema.safeParse({ ...article, source_id: null }).success).toBe(false);
    expect(schema.safeParse({ ...article, published_at: null }).success).toBe(false);
  });

  // "Published" beside a Draft workflow badge read as Queer Guide's own
  // publication state; it is the publisher's date.
  it('labels the source date as the source’s, distinct from Queer Guide publication', () => {
    expect(field('published_at').label).toBe('Source published on');
    expect(field('published_at').helpText).toMatch(/not Queer Guide publication/);
  });

  it('explains excerpt and full text for both articles and podcast episodes', () => {
    for (const name of ['excerpt', 'content']) {
      expect(field(name).helpText).toMatch(/Articles:/);
      expect(field(name).helpText).toMatch(/Podcast episodes:/);
    }
  });

  it('calls the outlet Publisher and shows the medium as a read-only Format', () => {
    expect(field('publisher_name').label).toBe('Publisher');
    expect(field('media_type').readOnly).toBe(true);
    expect(newsArticleFields.some((f) => f.label === 'Medium')).toBe(false);
  });

  it('names its tabs by task', () => {
    expect(newsArticleContentType.fieldGroupLabels?.basic).toBe('Story & attribution');
  });
});
