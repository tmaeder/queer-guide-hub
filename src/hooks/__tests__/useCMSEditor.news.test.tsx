/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  updates: [] as Record<string, unknown>[],
}));
const chain = vi.hoisted(() => (table: string) => {
  let result = table === 'news_articles' ? state.row : null;
  const query: Record<string, unknown> = {
    update: (patch: Record<string, unknown>) => {
      state.updates.push(patch);
      state.row = { ...state.row, ...patch };
      result = state.row;
      return query;
    },
    single: async () => ({ data: result, error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
    then: (done: (value: unknown) => void) => done({ data: result ? [result] : [], error: null }),
  };
  for (const name of ['select', 'eq', 'upsert', 'in', 'is', 'limit', 'order'])
    query[name] = () => query;
  return query;
});
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'editor' } }) }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: chain } }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedFrom: chain, untypedRpc: vi.fn() }));
vi.mock('@/config/contentTypeRegistry', async () => {
  const { newsArticleContentType } = await import('@/config/contentTypes/news');
  return { getContentType: () => newsArticleContentType };
});
import { useCMSEditor } from '../useCMSEditor';
import { newsArticleFields } from '@/config/contentTypes/news';

describe('news editor', () => {
  beforeEach(() => {
    state.updates = [];
    state.row = {
      id: 'n1',
      title: 'Old title',
      excerpt: 'Old excerpt',
      url: 'https://example.org/article',
      source_id: '00000000-0000-0000-0000-000000000001',
      published_at: '2026-12-16T12:00:00Z',
      category_canonical: 'general',
      quality_score: 100,
      quality_score_before: 0.8,
      relevance_score: 0.9,
      lgbti_relevance_score: 0.7,
      updated_at: '2026-12-16T12:00:00Z',
    };
  });

  it('saves a text correction on an article with quality 100 and leaves the score alone', async () => {
    const { result } = renderHook(() =>
      useCMSEditor({ contentType: 'news_articles', itemId: 'n1' }),
    );
    await waitFor(() => expect(result.current.state.data.title).toBe('Old title'));
    act(() => result.current.setFields({ title: 'New title', excerpt: 'New excerpt' }));
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(result.current.state.errors).toEqual({});
    expect(state.updates).toHaveLength(1);
    expect(Object.keys(state.updates[0]).sort()).toEqual(['excerpt', 'title', 'updated_at']);
    expect(state.row.quality_score).toBe(100);
  });

  it('shows quality as a calculated 0–100 value, apart from the 0–1 scores', () => {
    const field = (name: string) => newsArticleFields.find((f) => f.name === name);
    expect(field('quality_score')).toMatchObject({ readOnly: true, min: 0, max: 100 });
    expect(field('quality_score_before')).toMatchObject({ readOnly: true, max: 1 });
    expect(field('lgbti_relevance_score')).toMatchObject({ max: 1 });
    const labels = newsArticleFields.filter((f) => /score/.test(f.name)).map((f) => f.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
