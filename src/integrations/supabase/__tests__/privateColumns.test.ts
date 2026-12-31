import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createPrivateColumnFetch, rewriteSelect, selectNeedsRewrite } from '../privateColumns';

const BASE = 'https://x.supabase.co/rest/v1';
const READABLE = ['id', 'name', 'website'];

function harness(rpcStatus = 200) {
  const calls: string[] = [];
  const base = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith('/rpc/readable_columns'))
      return new Response(JSON.stringify(READABLE), { status: rpcStatus });
    return new Response('[]', { status: 200 });
  });
  return { calls, wrapped: createPrivateColumnFetch(base as unknown as typeof fetch) };
}

const selectOf = (url: string) => new URL(url).searchParams.get('select');

describe('private column rewrite', () => {
  it('replaces a top-level * and keeps embeds', () => {
    expect(rewriteSelect('venues', '*, cities(id, name)', READABLE)).toBe(
      'id,name,website,cities(id, name)',
    );
  });

  it('drops top-level private columns but not embedded ones', () => {
    expect(rewriteSelect('venues', 'id,email,email_lower,org:organizations(email)', READABLE)).toBe(
      'id,org:organizations(email)',
    );
    expect(selectNeedsRewrite('venues', 'id,cities(*)')).toBe(false);
    expect(selectNeedsRewrite('events', '*')).toBe(false);
  });

  it('rewrites requests to the three tables and caches the column list', async () => {
    const { calls, wrapped } = harness();
    await wrapped(`${BASE}/venues?select=*&id=eq.1`, { headers: { apikey: 'k' } });
    await wrapped(`${BASE}/venues?select=*,cities(id)`, { headers: { apikey: 'k' } });
    const reads = calls.filter((u) => u.includes('/venues?'));
    expect(reads.map(selectOf)).toEqual(['id,name,website', 'id,name,website,cities(id)']);
    expect(calls.filter((u) => u.endsWith('/rpc/readable_columns'))).toHaveLength(1);
  });

  it('leaves other tables untouched', async () => {
    const { calls, wrapped } = harness();
    await wrapped(`${BASE}/events?select=*`, {});
    expect(calls).toEqual([`${BASE}/events?select=*`]);
  });

  it('sends the request unchanged when the column list cannot be read', async () => {
    const { calls, wrapped } = harness(404);
    await wrapped(`${BASE}/hotels?select=*`, {});
    expect(selectOf(calls.at(-1)!)).toBe('*');
  });

  it('is installed on the shared client', () => {
    const src = readFileSync('src/integrations/supabase/client.ts', 'utf8');
    expect(src).toMatch(/global:\s*\{\s*fetch:\s*createPrivateColumnFetch\(\)\s*\}/);
  });
});

describe('entity email lockdown migration', () => {
  const sql = readFileSync(
    'supabase/migrations/99991798713605_entity_email_column_lockdown.sql',
    'utf8',
  ).replace(/^\s*--.*$/gm, '');

  it('revokes the table grant and re-grants every column except email', () => {
    expect(sql).toMatch(/revoke select on %s from public, anon, authenticated/);
    expect(sql).toMatch(/grant select \(%s\) on %s to anon, authenticated/);
    expect(sql).toMatch(/attname not in \('email', 'email_lower'\)/);
  });

  it('keeps the grant enforced after later DDL', () => {
    expect(sql).toMatch(
      /create event trigger entity_email_grant_guard\s+on ddl_command_end\s+when tag in \('ALTER TABLE', 'GRANT', 'REVOKE'\)/,
    );
  });

  it('gates the staff read and keeps the sentinel off the API roles', () => {
    expect(sql).toMatch(/has_any_role_jwt\(array\['admin', 'moderator', 'editor'\]/);
    expect(sql).toMatch(/revoke all on function public\.admin_entity_email\(text, uuid\) from public, anon;/);
    expect(sql).toMatch(
      /revoke all on function public\.entity_email_exposure\(\) from public, anon, authenticated;/,
    );
  });
});

describe('session-data chunk', () => {
  it('holds every module client.ts imports, or the startup chunks import each other', () => {
    // includeDependenciesRecursively is false: an import of client.ts that the regex
    // misses lands in app-startup, and /admin intermittently never mounted (2026-12-31).
    const vite = readFileSync('vite.config.ts', 'utf8');
    const rule = vite.match(/name: 'session-data',\s*test: (\/.+\/),/)?.[1];
    expect(rule).toBeTruthy();
    const re = new RegExp(rule!.slice(1, -1));
    const client = readFileSync('src/integrations/supabase/client.ts', 'utf8');
    const local = [...client.matchAll(/^import (?!type )[^'"]*from '\.\/([\w-]+)';/gm)].map((m) => m[1]);
    expect(local).toContain('privateColumns');
    for (const mod of local) expect(`/src/integrations/supabase/${mod}.ts`).toMatch(re);
  });
});
