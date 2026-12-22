import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991797921434: the venue commit uses the dedup match again, but only
 * when the row's own name and place corroborate it. Without it, every staged
 * row that dedup matched but the identity resolver could not (no category on
 * the staged document) was inserted as a second venue: 312 since 2026-12-12.
 * The hint alone is not proof either (dedup matched "Subway" to another
 * Subway at a different address), so both halves are asserted. Comment lines
 * are stripped so the header cannot satisfy an assertion.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const sql = code(
  readFileSync(
    join(root, 'supabase/migrations/99991797921434_venue_commit_corroborated_dedup_match.sql'),
    'utf8',
  ),
);
const helper = sql.slice(
  sql.indexOf('create or replace function api_private.staged_venue_match_corroborated'),
  sql.indexOf('$fn$;'),
);
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));
const merge = sql.slice(sql.indexOf('do $merge$'), sql.indexOf('end $merge$'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('end $verify$'));

describe('venue commit corroborated dedup match', () => {
  it('vetoes a country, phone or house-number contradiction before anything else', () => {
    const veto = helper.slice(0, helper.indexOf('v_xa := public.dedup_despace'));
    expect(veto).toMatch(/p_country_id <> m\.country_id then\s+return false/);
    expect(veto).toMatch(/btrim\(p_phone_e164\) <> btrim\(m\.phone_e164\) then\s+return false/);
    expect(veto).toMatch(/v_ha <> v_hb then return false/);
    expect(veto).toContain('duplicate_of_id is null and closed_at is null');
  });

  it('requires the name to agree, digits included', () => {
    expect(helper).toContain(
      "regexp_replace(v_fa, '\\D', '', 'g') <> regexp_replace(v_fb, '\\D', '', 'g') then return false",
    );
    expect(helper).toContain('extensions.levenshtein(v_fa, v_fb) <= 1');
    expect(helper).toMatch(
      /if not coalesce\(\s+\(nullif\(v_xa, ''\) is not null and v_xa = v_xb\)/,
    );
  });

  it('requires the place to agree: 150 m, or same city, house number and street', () => {
    expect(helper).toMatch(/if v_dm < 150 then return true; end if;/);
    expect(helper).toMatch(
      /if p_city_id is null or p_city_id is distinct from m\.city_id or v_ha is null or v_hb is null then\s+return false/,
    );
    expect(helper).toContain('dedup_street_key(p_address)');
    // The name check must come before any path that returns true.
    expect(helper.indexOf('extensions.levenshtein')).toBeLessThan(helper.indexOf('return true'));
  });

  it('checks the corroborated match before the identity resolver, by exact-once patch', () => {
    expect(patch).toContain(
      "pg_get_functiondef('public.commit_venue_staging_item(uuid,text)'::regprocedure)",
    );
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(patch).toContain('execute replace(v_def, v_old, v_new)');
    const v_new = patch.slice(patch.indexOf('v_new constant text'), patch.indexOf('v_def text;'));
    expect(v_new.indexOf('staged_venue_match_corroborated')).toBeLessThan(
      v_new.indexOf('resolve_content_identity'),
    );
    expect(v_new).toContain("v_stage.dedup_status IN ('duplicate', 'merge_candidate')");
    expect(sql).not.toMatch(/create or replace function public\.commit_venue_staging_item/i);
  });

  it('merges only corroborated pairs, keeps the older venue and skips human-distinct pairs', () => {
    expect(merge).toContain('api_private.staged_venue_match_corroborated(k.id, n.name');
    expect(merge).toContain('k.created_at < n.created_at');
    expect(merge).toContain("q.decision_kind = 'human_distinct'");
    expect(merge).toContain('perform api_private.merge_venues(r.keep_id, r.drop_id)');
  });

  it('is not callable by clients and is verified after the patch', () => {
    expect(sql).toContain(
      'revoke all on function api_private.staged_venue_match_corroborated(uuid, text, text, uuid, uuid, text, numeric, numeric, text) from public, anon, authenticated',
    );
    expect(verify.match(/^\s+raise exception '/gm)).toHaveLength(3);
  });
});
