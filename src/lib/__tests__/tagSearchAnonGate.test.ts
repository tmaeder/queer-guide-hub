import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Glossary terms that RLS hides from signed-out visitors
 * (tag_is_anon_gated: sensitive and not reviewed/locked) were still indexed
 * into search_documents with safety_gated = false, so anonymous search and the
 * public MCP tools returned them. 99991797009649 mirrors the gate onto the
 * search row. These checks pin the fix and stop a later restatement of the
 * safety mirror or the tag search trigger from silently dropping it.
 *
 * Text checks against migrations so they run in CI without credentials; the
 * behaviour was verified on a local PostgreSQL 17.
 */

const DIR = join(process.cwd(), 'supabase', 'migrations');
const FILE = '99991797009649_tag_search_anon_gate.sql';

const strip = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');

const raw = readFileSync(join(DIR, FILE), 'utf8');
const sql = strip(raw);

function block(tag: string): string {
  const start = sql.indexOf(`do $${tag}$`);
  expect(start, `do $${tag}$ not found`).toBeGreaterThan(-1);
  const end = sql.indexOf(`end $${tag}$`, start);
  expect(end).toBeGreaterThan(start);
  return sql.slice(start, end);
}

describe('99991797009649 tag search anon gate', () => {
  it('the comment stripper removes the header, so negative checks are not vacuous', () => {
    expect(raw.length).toBeGreaterThan(sql.length + 500);
  });

  it('adds a tag branch to the safety mirror through the shared predicate', () => {
    const patch = block('patch');
    expect(patch).toMatch(/pg_get_functiondef\('public\.set_search_document_safety_gated\(\)'/);
    expect(patch).toMatch(
      /when ''tag'' then coalesce\(\(select public\.tag_is_anon_gated\(is_sensitive, verification_status\)/,
    );
    expect(patch).toMatch(/from public\.unified_tags where id = new\.entity_id\), false\)/);
    // The replacement must keep the fallback, or every other entity type breaks.
    expect(patch).toMatch(/replace\(d, 'else false',[\s\S]*else false'\)/);
    expect(patch).toMatch(/execute replace/);
  });

  it('makes a change to either gate column reindex the term', () => {
    const trig = block('trigger');
    expect(trig).toMatch(/'UPDATE OF is_sensitive, '/);
    expect(trig).toMatch(/'UPDATE OF verification_status, '/);
    expect(trig).toMatch(/execute v_new/);
  });

  it('backfills only gated rows, in bounded batches', () => {
    const bf = block('backfill');
    expect(bf).toMatch(/set safety_gated = true/);
    expect(bf).toMatch(/public\.tag_is_anon_gated\(t\.is_sensitive, t\.verification_status\)/);
    expect(bf).toMatch(/limit 500/);
    expect(bf).toMatch(/exit when v_n = 0/);
  });

  it('raises when a gated term stays visible or a public one is hidden', () => {
    const v = block('verify');
    expect(v).toMatch(/if v_bad <> 0 then\s+raise exception 'tag_search_anon_gate P3/);
    expect(v).toMatch(/if v_over <> 0 then\s+raise exception 'tag_search_anon_gate P4/);
    expect(v).toMatch(/and not sd\.safety_gated\s+and public\.tag_is_anon_gated/);
    expect(v).not.toMatch(/where false|if \(?false\)? then/);
  });
});

describe('later migrations keep the gate', () => {
  const later = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql') && f > FILE)
    .map((f) => ({ f, sql: strip(readFileSync(join(DIR, f), 'utf8')) }));

  it('every later restatement of the safety mirror keeps the tag branch', () => {
    for (const { f, sql: s } of later) {
      if (/create\s+or\s+replace\s+function\s+public\.set_search_document_safety_gated/i.test(s)) {
        expect(s, `${f} drops the tag branch`).toMatch(/when 'tag'[\s\S]*tag_is_anon_gated/);
      }
    }
  });

  it('every later recreation of the tag search trigger keeps the gate columns', () => {
    for (const { f, sql: s } of later) {
      const m = s.match(/create\s+trigger\s+trg_search_documents_tag\b[\s\S]*?execute function/i);
      if (m) {
        expect(m[0], `${f} drops is_sensitive`).toMatch(/\bis_sensitive\b/);
        expect(m[0], `${f} drops verification_status`).toMatch(/\bverification_status\b/);
      }
    }
  });
});
