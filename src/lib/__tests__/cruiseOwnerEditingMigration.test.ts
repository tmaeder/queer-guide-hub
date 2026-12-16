import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MIGRATION = 'supabase/migrations/99991797435386_cruise_owner_editing.sql';
// Comments quote the rules being asserted, so assertions run on code only.
const sql = readFileSync(MIGRATION, 'utf8').replace(/--[^\n]*/g, '');

const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start, `${name} defined`).toBeGreaterThanOrEqual(0);
  return sql.slice(start, sql.indexOf('$fn$;', start));
};

describe('cruise owner editing migration', () => {
  it('rights come from a VERIFIED organisation claim of the caller, re-read on every call', () => {
    const body = fn('cruise_owner_claim');
    expect(body).toContain("c.entity_type = 'organizations'");
    expect(body).toContain('c.entity_id = s.organization_id');
    expect(body).toContain("c.status = 'verified'");
    expect(body).toContain('c.user_id = auth.uid()');
    for (const f of ['update_managed_cruise', 'request_cruise_change'])
      expect(fn(f)).toMatch(
        /v_claim := public\.cruise_owner_claim\(p_event_id\);\s+if v_claim is null then\s+raise exception/,
      );
  });

  it('the helper is not callable by clients; the operator RPCs are not callable by anon', () => {
    expect(sql).toContain(
      'revoke all on function public.cruise_owner_claim(uuid) from public, anon, authenticated;',
    );
    for (const sig of [
      'my_managed_cruises()',
      'update_managed_cruise(uuid, jsonb, timestamptz)',
      'request_cruise_change(uuid, jsonb)',
    ])
      expect(sql).toContain(`revoke all on function public.${sig} from public, anon;`);
  });

  it('live edits are limited to the fields decided on 2026-12-16', () => {
    const body = fn('update_managed_cruise');
    const list = body.slice(
      body.indexOf('if v_key not in ('),
      body.indexOf(') then', body.indexOf('if v_key not in (')),
    );
    const keys = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    expect(keys).toEqual(
      [
        'booking_status',
        'currency',
        'description',
        'price_includes',
        'price_min',
        'ticket_url',
      ].sort(),
    );
  });

  it('a live edit stamps status_checked_at and is optimistic-locked and audited', () => {
    const body = fn('update_managed_cruise');
    expect(body).toMatch(/status_checked_at = now\(\)/);
    expect(body).toMatch(/v_updated is distinct from p_expected_updated_at then\s+raise exception/);
    expect(body).toContain("'cruise_updated'");
  });

  it('a change request cannot move the cruise to another organisation, and only one waits at a time', () => {
    const body = fn('request_cruise_change');
    expect(body).toMatch(/'\{cruise,organizer\}',\s+jsonb_build_object\('organization_id', v_org/);
    expect(body).toMatch(/data->>'target_event_id' = p_event_id::text\s+\) then\s+raise exception/);
    expect(body).toContain("'change_request', true");
  });

  it('accept_cruise_submission is patched, not restated, and only a change request on its own target overwrites', () => {
    expect(sql).not.toMatch(/create or replace function public\.accept_cruise_submission/);
    expect(sql).toContain("and v_data->>''target_event_id'' = p_event_id::text;");
    expect(sql).toContain('title       = case when v_change then v_title else e.title end,');
    expect(sql).toMatch(/anchor not found exactly once/);
  });
});
