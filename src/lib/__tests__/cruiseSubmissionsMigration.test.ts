import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MIGRATION = 'supabase/migrations/99991797104381_cruise_submissions.sql';
const raw = readFileSync(MIGRATION, 'utf8');
// Comments quote the rules being asserted, so assertions run on code only.
const sql = raw.replace(/--[^\n]*/g, '');

const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start, `${name} defined`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf('$fn$;', start);
  return sql.slice(start, end);
};

describe('cruise submissions migration', () => {
  it('accept_cruise_submission is admin-gated and never reachable by anon', () => {
    const body = fn('accept_cruise_submission');
    expect(body).toMatch(/if not public\.has_role_jwt\('admin'\) then\s+raise exception/);
    expect(sql).toMatch(
      /revoke all on function public\.accept_cruise_submission\(uuid, uuid, jsonb\) from public, anon;/,
    );
  });

  it('candidate search and port preview are gated to admin or moderator', () => {
    expect(fn('cruise_submission_candidates')).toMatch(
      /has_any_role_jwt\(array\['admin', 'moderator'\]::public\.app_role\[\]\)/,
    );
    expect(fn('cruise_submission_port_cities')).toMatch(
      /has_any_role_jwt\(array\['admin', 'moderator'\]::public\.app_role\[\]\)/,
    );
    for (const f of ['cruise_submission_candidates(uuid)', 'cruise_submission_port_cities(uuid[])'])
      expect(sql).toContain(`revoke all on function public.${f} from public, anon;`);
  });

  it('refuses a port call without a city instead of publishing a hole in the route', () => {
    expect(fn('accept_cruise_submission')).toMatch(
      /not coalesce\(\(p->>'is_sea_day'\)::boolean, false\)\s+and nullif\(p->>'city_id', ''\) is null/,
    );
  });

  it('saves the itinerary through admin_save_cruise, the same path as the CMS', () => {
    expect(fn('accept_cruise_submission')).toContain(
      'perform public.admin_save_cruise(v_event, v_sailing, v_port_rows);',
    );
  });

  it('marks the submission approved in the same statement that records its event', () => {
    const body = fn('accept_cruise_submission');
    const upd = body.slice(body.indexOf('update public.community_submissions set'));
    const stmt = upd.slice(0, upd.indexOf(';'));
    expect(stmt).toContain("status            = 'approved'");
    expect(stmt).toContain('promoted_to_id    = v_event');
  });

  it('completing an existing event only fills empty fields, except the type', () => {
    const body = fn('accept_cruise_submission');
    const upd = body.slice(body.indexOf('update public.events e set'));
    const stmt = upd.slice(0, upd.indexOf('returning'));
    expect(stmt).toContain("event_type  = 'cruise'");
    expect(stmt).toMatch(/ticket_url\s+= coalesce\(nullif\(e\.ticket_url, ''\)/);
    expect(stmt).toMatch(/description = coalesce\(nullif\(e\.description, ''\)/);
    expect(stmt).not.toMatch(/\btitle\s*=/);
  });

  it('a plain approve of a cruise submission is refused when nothing was created', () => {
    const body = fn('tg_cruise_submission_requires_event');
    expect(body).toMatch(/new\.content_type = 'cruise'/);
    expect(body).toMatch(/new\.promoted_to_id is null then\s+raise exception/);
    expect(sql).toMatch(
      /create trigger cruise_submission_requires_event\s+before update of status on public\.community_submissions/,
    );
  });

  it('the community stager never picks up cruise submissions', () => {
    const stager = readFileSync('supabase/functions/source-community-submissions/index.ts', 'utf8');
    const map = stager.slice(
      stager.indexOf('const TARGET_TABLE'),
      stager.indexOf('}', stager.indexOf('const TARGET_TABLE')),
    );
    expect(map).not.toMatch(/\bcruise\b/);
  });
});
