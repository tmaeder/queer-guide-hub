import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const base = readFileSync('supabase/migrations/99991795262696_translation_nas_queue.sql', 'utf8');
const wrapper = readFileSync(
  'supabase/migrations/99991798536547_event_translation_wrapper_equivalence.sql',
  'utf8',
);
const migration = readFileSync(
  'supabase/migrations/99991798549901_review_qsc_exact_css_translated.sql',
  'utf8',
);
const sourceFunction = (name: string) => {
  const start = base.indexOf('create or replace function public.' + name + '(');
  expect(start).toBeGreaterThan(-1);
  const end = base.indexOf('$$;', start);
  expect(end).toBeGreaterThan(start);
  return base.slice(start, end + 3);
};
const hash = (s: string) => createHash('md5').update(s).digest('hex');
const id = (n: number) => 'fe000000-0000-0000-0000-' + String(n).padStart(12, '0');
const version = '2026-12-29T13:06:00Z';
const css =
  '#block-ID { --stroke-style: none;--stroke-thickness: 2px; --tweak-text-block-stroke-color: hsla(var(--black-hsl), 1) ; } #block-ID .sqs-html-content { --tweak-text-block-padding: 6% 6% 6% 6%; --tweak-text-block-padding: initial; } #block-ID { mix-blend-mode: var(--tweak-text-block-blend ); border-radius: var(--tweak-text-block-radius); } #block-ID { --tweak-text-block-radius: 0px 0px 0px 0px; } #block-ID { --tweak-text-block-blend : normal; } #block-ID { --blur-value: blur(15px);} @media screen and (max-width: 767px) { #block-ID { } } @media screen and (max-width: 767px) { #block-ID .sqs-html-content { } } @media screen and (max-width: 767px) { } #block-ID { --opacity: 100%; --translate-x: 0px; --translate-y: 0px; --rotation: 0deg; --scale-x: 100%; --scale-y: 100%; --skew-x: 0deg; --skew-y: 0deg; --origin-x: 50%; --origin-y: 50%; --block-transform: none; opacity: var(--opacity, 1); transform: var(--block-transform); transform-origin: var(--origin-x) var(--origin-y); }';
const plain = 'Original event information.';
const original = plain + ' ' + css;
const oldMap = { de: 'Deutsche Fassung ' + css, fr: 'Texte français', ja: '日本語 ' + css };
const newMap = { de: 'Deutsche Fassung', fr: 'Texte français', ja: '日本語' };

it('preserves only the exact legacy maps for equivalent CSS removal without publishing or rehashing translations', async () => {
  expect(hash(css)).toBe('ae44cb7d049a8152d84af1a3b7e10cbd');
  expect(migration.match(/'::uuid, /g)).toHaveLength(8);
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create table events(
        id uuid primary key, title text default 'Keep me', description text, updated_at timestamptz,
        title_i18n jsonb default '{}', description_i18n jsonb default '{}',
        duplicate_of_id uuid, status text default 'active', review_status text default 'approved',
        is_public boolean default true, seo_indexable boolean default true,
        safety_gated boolean default false, gated_location_private boolean default false,
        needs_attention boolean default false, sensitivity_flags jsonb,
        field_provenance jsonb default '{}', website text default 'https://queersocialclub.com/events/test'
      );
      create table event_sources(id uuid primary key,event_id uuid,payload jsonb);
      create table content_translations(table_name text,record_id uuid,field_name text,language text,
        value text,status text,source_hash text,editorial_reviewed_value text,updated_at timestamptz default now());
      create table translation_jobs(entity_type text,entity_id uuid,field text,target_lang text,source_hash text,
        status text default 'pending',priority int default 0,updated_at timestamptz default now());
      create unique index pending_job on public.translation_jobs(entity_type,entity_id,field,target_lang) where status='pending';
      create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
    `);
    for (const fn of [
      'translation_locales',
      'translation_hash',
      'translation_is_source_field',
      'trg_translation_source_changed',
    ])
      await db.exec(sourceFunction(fn));
    await db.exec(wrapper);
    await db.exec(`
      create trigger trg_zz_translation_source before update of title,description on public.events
      for each row when (old.title is distinct from new.title or old.description is distinct from new.description)
      execute function public.trg_translation_source_changed();
    `);
    const hashes = (
      await db.query<{ before: string; after: string }>(
        'select md5($1::jsonb::text) before, md5($2::jsonb::text) after',
        [oldMap, newMap],
      )
    ).rows[0];
    for (let n = 1; n <= 5; n++) {
      await db.query(
        'insert into events(id,description,updated_at,description_i18n) values($1,$2,$3,$4)',
        [id(n), original, version, n === 4 ? { ...oldMap, fr: 'Nouvelle version' } : oldMap],
      );
      await db.query('insert into event_sources values($1,$2,\'{"original":true}\')', [
        id(100 + n),
        id(n),
      ]);
    }
    await db.exec(`
      insert into content_translations(table_name,record_id,field_name,language,value,status) values ('events','${id(2)}','description','de','reviewed','published');
      insert into translation_jobs(entity_type,entity_id,field,target_lang,status) values ('events','${id(3)}','description','de','running');
    `);
    const values = Array.from(
      { length: 4 },
      (_, i) =>
        " ('" +
        id(i + 1) +
        "'::uuid, '" +
        hash(original) +
        "', '" +
        hash(plain) +
        "', '" +
        version +
        "'::timestamptz, '" +
        hashes.before +
        "', '" +
        hashes.after +
        "')",
    );
    const fixture = migration
      .replace(
        /(select 1 from \(values\n)[\s\S]*?(\n         \) s\(id,)/,
        '$1' + values.join(',\n') + '$2',
      )
      .replace(
        /(FOR candidate IN SELECT \* FROM \(VALUES\n)[\s\S]*?(\n  \) AS snapshot)/,
        '$1' + values.map((v) => v.slice(0, -1) + ', 3)').join(',\n') + '$2',
      );
    const before = (await db.query('select * from events order by id')).rows;
    const sources = (await db.query('select * from event_sources order by id')).rows;
    await db.exec(fixture);
    const after = (await db.query('select * from events order by id')).rows;
    expect(after[0]).toMatchObject({
      description: plain,
      description_i18n: newMap,
      title: 'Keep me',
    });
    expect(after.slice(1)).toEqual(before.slice(1));
    expect((await db.query('select * from event_sources order by id')).rows).toEqual(sources);
    expect((await db.query('select count(*)::int n from admin_review_repairs')).rows).toEqual([
      { n: 1 },
    ]);
    expect((await db.query('select status from content_translations')).rows).toEqual([
      { status: 'published' },
    ]);
    expect((await db.query('select status from translation_jobs')).rows).toEqual([
      { status: 'running' },
    ]);
    await db.exec(fixture);
    expect((await db.query('select count(*)::int n from admin_review_repairs')).rows).toEqual([
      { n: 1 },
    ]);
    // Even a direct exact source/map edit is not an equivalence when a
    // current ledger record, job, or human-authenticated edit is present.
    for (const n of [2, 3]) {
      await db.query('update events set description=$2,description_i18n=$3 where id=$1', [
        id(n),
        plain,
        newMap,
      ]);
      expect(
        (await db.query('select description_i18n from events where id=$1', [id(n)])).rows,
      ).toEqual([{ description_i18n: {} }]);
    }
    expect((await db.query('select status from content_translations')).rows).toEqual([
      { status: 'stale' },
    ]);
    expect(
      (await db.query("select count(*)::int n from translation_jobs where status='running'")).rows,
    ).toEqual([{ n: 1 }]);
    await db.query('update events set description_i18n=$2 where id=$1', [id(4), oldMap]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id(99)]);
    await db.query('update events set description=$2,description_i18n=$3 where id=$1', [
      id(4),
      plain,
      newMap,
    ]);
    expect(
      (await db.query('select description_i18n from events where id=$1', [id(4)])).rows,
    ).toEqual([{ description_i18n: {} }]);
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    // Ordinary content changes and a different snapshot must still invoke normal
    // invalidation, even when the caller submits a translation map.
    await db.query('update events set description=$2,description_i18n=$3 where id=$1', [
      id(5),
      plain,
      newMap,
    ]);
    expect(
      (await db.query('select description_i18n from events where id=$1', [id(5)])).rows,
    ).toEqual([{ description_i18n: {} }]);
    await db.query('update events set description=$2 where id=$1', [id(1), 'Actual changed words']);
    expect(
      (await db.query('select description_i18n from events where id=$1', [id(1)])).rows,
    ).toEqual([{ description_i18n: {} }]);
    expect(
      (
        await db.query(
          "select count(*)::int n from translation_jobs where entity_id=$1 and status='pending'",
          [id(1)],
        )
      ).rows,
    ).toEqual([{ n: 3 }]);
  } finally {
    await db.close();
  }
}, 30000);
