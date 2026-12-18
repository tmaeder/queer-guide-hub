import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218154715 / 20261218155002: four groups of machine tag
 * proposals are retired or rejected without a person. Both files are live
 * (the first apply timed out client-side but committed), so both are read.
 * Comment lines are stripped so the headers cannot satisfy an assertion.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const read = (v: string) =>
  code(readFileSync(join(root, `supabase/migrations/${v}_review_tag_proposal_groups.sql`), 'utf8'));
const files = { first: read('20261218154715'), second: read('20261218155002') };

const fnBody = (sql: string, name: string) => {
  const start = sql.indexOf(`create or replace function api_private.${name}(`);
  return sql.slice(start, sql.indexOf('$fn$;', start));
};

describe.each(Object.entries(files))('tag proposal groups (%s apply)', (_, sql) => {
  const classifier = fnBody(sql, 'tag_proposal_group');
  const resolver = fnBody(sql, 'retire_tag_proposal_groups');
  const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('end $verify$'));

  it('classifies only pending imported entity-tag-rules-v1 proposals', () => {
    expect(classifier).toMatch(
      /s\.source is distinct from 'entity-tag-rules-v1' or s\.status <> 'pending'\s+or s\.metadata->>'origin' is distinct from 'imported-tag' then null/,
    );
  });

  it('never classifies a sensitive or adult tag, and checks that before any tag arm', () => {
    const guard = classifier.indexOf('when t.is_sensitive or t.is_adult then null');
    expect(guard).toBeGreaterThan(0);
    for (const arm of ["then 'wrong_facet'", "then 'type_redundant'", "then 'queer_friendly'"]) {
      expect(classifier.indexOf(arm)).toBeGreaterThan(guard);
    }
  });

  it('keeps each group to its measured shape', () => {
    expect(classifier).toContain(
      "s.entity_type = 'event' and t.slug = 'news-sports' then 'wrong_facet'",
    );
    expect(classifier).toContain(
      "t.slug in ('tour','cruise','community','party','workshop') and e.event_type::text = t.slug",
    );
    expect(classifier).toContain("t.slug = 'news-pride' and e.event_type::text = 'pride'");
    expect(classifier).toContain(
      "s.entity_type in ('venue','organization') and t.slug = 'queer-friendly' then 'queer_friendly'",
    );
    expect(classifier).toContain("when s.tag_id is null then 'unmapped'");
  });

  it('uses its own policy names, not the resolver that reopens friendly hints', () => {
    expect(resolver).toContain("v_policy := 'tag_proposal_group:v1:' || v_group");
    expect(sql).not.toMatch(/unsupported_friendly_hint:v1|unmapped_import_tag:v1/);
  });

  it('rejects only the wrong-facet group and supersedes the rest', () => {
    expect(resolver).toContain(
      "v_status := case v_group when 'wrong_facet' then 'rejected' else 'superseded' end",
    );
  });

  it('skips held rows and running review jobs', () => {
    expect(resolver).toMatch(
      /s\.reviewed_by is not null or s\.reviewed_at is not null or s\.metadata \?\| flags/,
    );
    expect(resolver).toContain("j.status = 'running' and j.lease_expires_at > now()");
    expect(resolver).toMatch(/then\s+v_skipped := v_skipped \+ 1;\s+continue;/);
  });

  it('writes nothing in a dry run', () => {
    const dry = resolver.indexOf('if p_dry_run then continue; end if;');
    expect(dry).toBeGreaterThan(0);
    expect(resolver.indexOf('update public.tag_suggestions')).toBeGreaterThan(dry);
  });

  it('audits every change and refuses to alter anything but status, reason and metadata', () => {
    expect(resolver).toContain("values ('tag_suggestion', s.id, v_policy, v_before, v_after)");
    expect(resolver).toMatch(/raise exception 'tag proposal retirement changed protected facts %'/);
    expect(resolver).toContain(
      "values ('review_case', c.id, v_policy || ':case', to_jsonb(c), v_case_after)",
    );
    expect(resolver).toContain('jsonb_array_length(members) = 1');
  });

  it('never touches record tags', () => {
    expect(sql).not.toMatch(/(insert into|update|delete from)\s+public\.unified_tag_assignments/i);
  });

  it('runs on the registry schedule and verifies the sensitive-tag invariant', () => {
    expect(sql).toContain("'9-59/15 * * * *')");
    expect(sql).toContain("select cron.schedule('review_tag_proposal_groups', '9-59/15 * * * *'");
    expect(verify).toMatch(/\(t\.is_sensitive or t\.is_adult\)\) then\s+raise exception/);
    expect(verify).toMatch(/j\.schedule = a\.schedule\) then\s+raise exception/);
  });
});

describe('first apply drained the backlog and proved no record tags moved', () => {
  const verify = files.first.slice(files.first.indexOf('do $verify$'));
  it('drains in one call before the verify block', () => {
    expect(files.first).toContain('select api_private.retire_tag_proposal_groups(1000, false);');
    expect(files.second).not.toContain('retire_tag_proposal_groups(1000, false)');
  });
  it('compares assignment counts against the snapshot and raises on any change', () => {
    expect(files.first).toContain('create temp table _tpg_tags on commit drop');
    expect(verify).toMatch(
      /where a\.n is distinct from b\.n;\s+if v_bad <> 0 then raise exception 'P2/,
    );
  });
  it('ties every resolution to an audit row', () => {
    expect(verify).toMatch(
      /if v_bad <> 0 then raise exception 'P3: % resolutions without an audit row'/,
    );
  });
});
