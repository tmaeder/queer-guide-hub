import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// 99991797071407 rewrites four checks in tag_prose_standard_signals() for speed
// and claims the counts are unchanged. This runs the previous definition
// (99991789858199) and the patched one side by side in PGlite, one fixture row
// at a time, and requires identical output for every row. The fixtures sit on
// both sides of every boundary the rewrite reasons about: the {0,N} prefix
// length, a sentence terminator before the match, word boundaries, case, the
// two lookaheads and the 200-character limit.

const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
const previous = readFileSync(
  resolve(migrationsDir, '99991789858199_tag_lead_register_and_spelling_signals.sql'),
  'utf8',
);
const migration = readFileSync(
  resolve(migrationsDir, '99991797071407_tag_prose_standard_signals_fast_regex.sql'),
  'utf8',
);

const start = previous.indexOf('create or replace function public.tag_prose_standard_signals()');
const end = previous.indexOf('$function$;', start) + '$function$;'.length;
const previousFunction = previous.slice(start, end);

const pad = (n: number) => 'x'.repeat(n);

type Arm =
  'unresolved_disambiguation' | 'surname_stub' | 'refers_to_lead' | 'commonwealth_in_own_voice';

// [description, arm under test, expected count for that arm]
const fixtures: [string, Arm, 0 | 1][] = [
  ['Foo may refer to:', 'unresolved_disambiguation', 1],
  ['Foo could refer to   : a, b', 'unresolved_disambiguation', 1],
  ['FOO MAY REFER TO: a, b', 'unresolved_disambiguation', 1],
  [`${pad(60)}may refer to: a`, 'unresolved_disambiguation', 1],
  [`${pad(61)}may refer to: a`, 'unresolved_disambiguation', 0],
  ['Foo. Bar may refer to: a', 'unresolved_disambiguation', 0],
  ['Pansexual people may refer to themselves as gender-blind', 'unresolved_disambiguation', 0],
  ['Smith is a surname.', 'surname_stub', 1],
  ['Notable people with the surname Smith include', 'surname_stub', 1],
  ['IS A SURNAME first', 'surname_stub', 1],
  [`${pad(79)} is a surname`, 'surname_stub', 1],
  [`${pad(80)} is a surname`, 'surname_stub', 0],
  ['Done! Smith is a surname', 'surname_stub', 0],
  ['This is a surnamesake', 'surname_stub', 0],
  ['Twink refers to a young man', 'refers_to_lead', 1],
  ['A bear is a slang term for a large man', 'refers_to_lead', 1],
  ['Queer is an umbrella term', 'refers_to_lead', 1],
  ['TWINK REFERS TO x', 'refers_to_lead', 1],
  ['A thing. It refers to y', 'refers_to_lead', 0],
  ['He prefers to stay home', 'refers_to_lead', 0],
  ['He prefers to stay and it refers to z', 'refers_to_lead', 1],
  [`${pad(59)} refers to z`, 'refers_to_lead', 1],
  [`${pad(60)} refers to z`, 'refers_to_lead', 0],
  ['This is a terminology note', 'refers_to_lead', 0],
  ['A favourite colour', 'commonwealth_in_own_voice', 1],
  ['Programmed play', 'commonwealth_in_own_voice', 0],
  ['A programme of events', 'commonwealth_in_own_voice', 1],
  ['Programmes for members', 'commonwealth_in_own_voice', 1],
  ['Programmed, then a programme', 'commonwealth_in_own_voice', 1],
  ['PROGRAMMED', 'commonwealth_in_own_voice', 0],
  ['Haemophilus influenzae', 'commonwealth_in_own_voice', 0],
  ['HAEMOPHILUS and haemoglobin', 'commonwealth_in_own_voice', 1],
  ['An organism', 'commonwealth_in_own_voice', 0],
  ['An organisation', 'commonwealth_in_own_voice', 1],
  ['ORGANISE a party', 'commonwealth_in_own_voice', 1],
  ['Organising a party', 'commonwealth_in_own_voice', 1],
  ['Gay neighbourhood', 'commonwealth_in_own_voice', 1],
  ['Neighborhood bar', 'commonwealth_in_own_voice', 0],
  [`A colour ${pad(200)}`, 'commonwealth_in_own_voice', 0],
];

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create table public.unified_tags (status text, description text);
  `);
  await db.exec(previousFunction);
  await db.exec(
    'alter function public.tag_prose_standard_signals() rename to tag_prose_standard_signals_previous',
  );
  await db.exec(previousFunction);
  await db.exec(migration);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

async function run(fn: string): Promise<Record<string, unknown>> {
  const r = await db.query<{ v: Record<string, unknown> }>(`select public.${fn}() as v`);
  return r.rows[0].v;
}

describe('tag_prose_standard_signals fast regex rewrite', () => {
  it('replaced the counted-prefix regexes', async () => {
    const r = await db.query<{ src: string; conf: string[] }>(
      `select prosrc as src, proconfig as conf from pg_proc where proname = 'tag_prose_standard_signals'`,
    );
    expect(r.rows[0].src).not.toContain('{0,60}');
    expect(r.rows[0].src).not.toContain('{0,80}');
    expect(r.rows[0].src).toContain('regexp_instr(');
    expect(r.rows[0].conf).toContain('statement_timeout=30s');
  });

  it.each(fixtures)('%s -> %s = %i, same as before', async (description, arm, expected) => {
    await db.exec('truncate public.unified_tags');
    await db.query(`insert into public.unified_tags values ('active', $1)`, [description]);
    const before = await run('tag_prose_standard_signals_previous');
    const after = await run('tag_prose_standard_signals');
    expect(before.probe_ok).toBe(true);
    expect(before[arm]).toBe(expected);
    expect(after).toEqual(before);
  });

  it('gives the same counts over all fixtures at once', async () => {
    await db.exec('truncate public.unified_tags');
    for (const [description] of fixtures) {
      await db.query(`insert into public.unified_tags values ('active', $1)`, [description]);
    }
    await db.query(`insert into public.unified_tags values ('deprecated', 'A colour')`);
    const before = await run('tag_prose_standard_signals_previous');
    const after = await run('tag_prose_standard_signals');
    expect(after).toEqual(before);
    expect(before.rows_scanned).toBe(fixtures.length);
  });

  it('re-applying the migration leaves the function alone', async () => {
    const before = await db.query<{ src: string }>(
      `select prosrc as src from pg_proc where proname = 'tag_prose_standard_signals'`,
    );
    await db.exec(migration);
    const after = await db.query<{ src: string }>(
      `select prosrc as src from pg_proc where proname = 'tag_prose_standard_signals'`,
    );
    expect(after.rows[0].src).toBe(before.rows[0].src);
  });
});
