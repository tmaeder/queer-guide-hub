/**
 * Client for the queer-guide-assistant worker (assistant.queer.guide).
 *
 * POST /assistant  { message, conversation_id?, user_id?, session_id? }
 *   → { conversation_id, reply, cards, grounding_ok, unverified_refs? }
 *
 * The worker runs a Workers AI tool-calling loop grounded in the search_documents
 * RPCs + AutoRAG knowledge_search; `cards` are the only thing the UI renders as
 * entities (grounding by construction). Non-streaming for now.
 */

import { getSessionId } from '@/lib/searchClient';
import { supabase } from '@/integrations/supabase/client';

const ASSISTANT_URL =
  import.meta.env.VITE_ASSISTANT_URL || 'https://assistant.queer.guide';
const SEARCH_URL = import.meta.env.VITE_SEARCH_PROXY_URL || 'https://search.queer.guide';
const NATIVE_CONVERSATION_PREFIX = 'typesense:';

/** A grounded entity card — mirrors the worker `Card` shape. */
export interface AssistantCard {
  objectID: string;
  type: string;
  title?: string;
  city?: string;
  country?: string;
  slug?: string;
  imageUrl?: string;
  category?: string;
  [key: string]: unknown;
}

export interface AssistantReply {
  conversation_id: string;
  reply: string;
  cards: AssistantCard[];
  grounding_ok: boolean;
  unverified_refs?: string[];
}

export interface AskAssistantArgs {
  message: string;
  conversationId?: string;
  userId?: string;
  signal?: AbortSignal;
  /**
   * Cloudflare Turnstile token. The worker rejects with 403 when a
   * TURNSTILE_SECRET is configured and no valid token is sent (anti-abuse on the
   * public 70B endpoint — cost control, invoice IN-72568830). Optional here so
   * the worker's fail-open default keeps chat working before Turnstile is
   * provisioned; pass it once the widget is wired.
   */
  turnstileToken?: string | null;
}

export class AssistantException extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'AssistantException';
  }
}

export async function askAssistant({
  message,
  conversationId,
  userId,
  signal,
  turnstileToken,
}: AskAssistantArgs): Promise<AssistantReply> {
  const controller = new AbortController();
  // The tool loop can take a few seconds (embed + RPC + synthesis turn).
  const timeout = setTimeout(() => controller.abort('timeout'), 25_000);
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  try {
    // Safety layer: attach the access token so the assistant can verify the
    // user is logged in and surface high-risk-country (gated) venues in chat,
    // matching the rest of the product. Anonymous → no token → gated hidden.
    let authHeader: Record<string, string> = {};
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) authHeader = { Authorization: `Bearer ${token}` };
    } catch {
      /* unauthenticated — proceed without the header */
    }

    const nativeId = conversationId?.startsWith(NATIVE_CONVERSATION_PREFIX)
      ? conversationId.slice(NATIVE_CONVERSATION_PREFIX.length)
      : undefined;
    const pageSearch = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
    const nativeOptIn = pageSearch?.get('assistant_engine') === 'typesense';
    if (authHeader.Authorization && (nativeOptIn || nativeId)) {
      const types = pageSearch?.get('types')?.split(',').filter(Boolean);
      const native = await fetch(`${SEARCH_URL}/conversation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader },
        body: JSON.stringify({ query: message, ...(types?.length && { types }), ...(nativeId && { conversationId: nativeId }) }),
        signal: controller.signal,
      }).catch(() => null);
      if (native?.status === 429) throw new AssistantException('rate_limited', 429);
      if (native?.ok) {
        const answer = (await native.json().catch(() => null)) as { answer?: string; conversationId?: string; sources?: AssistantCard[] } | null;
        if (answer?.answer && answer.conversationId && Array.isArray(answer.sources)) {
          return {
            conversation_id: NATIVE_CONVERSATION_PREFIX + answer.conversationId,
            reply: answer.answer,
            cards: answer.sources,
            grounding_ok: answer.sources.length > 0,
          };
        }
      }
    }

    const res = await fetch(`${ASSISTANT_URL}/assistant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader },
      body: JSON.stringify({
        message,
        ...(conversationId && !nativeId && { conversation_id: conversationId }),
        ...(userId && { user_id: userId }),
        ...(turnstileToken && { turnstile_token: turnstileToken }),
        session_id: getSessionId(),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let detail = `assistant ${res.status}`;
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error) detail = body.error;
      } catch {
        /* non-JSON error body */
      }
      throw new AssistantException(detail, res.status);
    }

    return (await res.json()) as AssistantReply;
  } catch (err) {
    if (err instanceof AssistantException) throw err;
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new AssistantException('The guide took too long to respond.');
    }
    throw new AssistantException("Couldn't reach the guide.");
  } finally {
    clearTimeout(timeout);
  }
}
