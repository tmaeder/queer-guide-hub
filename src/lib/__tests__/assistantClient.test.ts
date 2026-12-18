import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/searchClient', () => ({ getSessionId: () => 'test-session' }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'fixture' } } }) } },
}));

import { askAssistant } from '../assistantClient';

afterEach(() => {
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('Typesense assistant pilot', () => {
  it('routes a signed-in opt-in and its follow-up to native conversation', async () => {
    history.replaceState(null, '', '/search?assistant_engine=typesense&types=city');
    const source = { objectID: 'fixture', type: 'city', title: 'Berlin' };
    const fetcher = vi.fn(async () => Response.json({ answer: 'Berlin, Germany', conversationId: 'native', sources: [source] }));
    vi.stubGlobal('fetch', fetcher);
    const first = await askAssistant({ message: 'Where is Berlin?' });
    expect(first).toEqual({ conversation_id: 'typesense:native', reply: 'Berlin, Germany', cards: [source], grounding_ok: true });
    const [, firstOptions] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(firstOptions.body))).toEqual({ query: 'Where is Berlin?', types: ['city'] });
    history.replaceState(null, '', '/search');
    await askAssistant({ message: 'What country?', conversationId: first.conversation_id });
    const [url, init] = fetcher.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toContain('/conversation');
    expect(JSON.parse(String(init.body))).toEqual({ query: 'What country?', conversationId: 'native' });
  });

  it('falls back without passing a native history ID to the existing assistant', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(Response.json({ conversation_id: 'standard', reply: 'Berlin', cards: [], grounding_ok: false }));
    vi.stubGlobal('fetch', fetcher);
    const answer = await askAssistant({ message: 'Where is Berlin?', conversationId: 'typesense:expired' });
    expect(answer.conversation_id).toBe('standard');
    const [url, init] = fetcher.mock.calls[1];
    expect(url).toContain('/assistant');
    expect(JSON.parse(String(init.body))).not.toHaveProperty('conversation_id');
  });
});
