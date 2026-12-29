import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/99991798549900_review_qsc_exact_css_suffix.sql',
  'utf8',
);
const hash = (s: string) => createHash('md5').update(s).digest('hex');
const id = (n: number) => 'ff000000-0000-0000-0000-' + String(n).padStart(12, '0');
const version = '2026-12-29T13:06:00Z';
const css =
  '#block-ID { --stroke-style: none;--stroke-thickness: 2px; --tweak-text-block-stroke-color: hsla(var(--black-hsl), 1) ; } #block-ID .sqs-html-content { --tweak-text-block-padding: 6% 6% 6% 6%; --tweak-text-block-padding: initial; } #block-ID { mix-blend-mode: var(--tweak-text-block-blend ); border-radius: var(--tweak-text-block-radius); } #block-ID { --tweak-text-block-radius: 0px 0px 0px 0px; } #block-ID { --tweak-text-block-blend : normal; } #block-ID { --blur-value: blur(15px);} @media screen and (max-width: 767px) { #block-ID { } } @media screen and (max-width: 767px) { #block-ID .sqs-html-content { } } @media screen and (max-width: 767px) { } #block-ID { --opacity: 100%; --translate-x: 0px; --translate-y: 0px; --rotation: 0deg; --scale-x: 100%; --scale-y: 100%; --skew-x: 0deg; --skew-y: 0deg; --origin-x: 50%; --origin-y: 50%; --block-transform: none; opacity: var(--opacity, 1); transform: var(--block-transform); transform-origin: var(--origin-x) var(--origin-y); }';
const plain = 'Original event information, unchanged.';
const original = plain + '  ' + css.replaceAll('#block-ID', '#block-9876');
const other = original + ' trailing non-CSS text';

it('repairs only exact unchanged snapshots, retaining receipts and skipping protected, translated or changed records', async () => {
  expect(hash(css)).toBe('ae44cb7d049a8152d84af1a3b7e10cbd');
  expect(migration.match(/'::uuid, /g)).toHaveLength(84);
  const db = new PGlite();
  try {
    await db.exec(`
      create table events(
        id uuid primary key, description text, updated_at timestamptz,
        duplicate_of_id uuid, status text default 'active', review_status text default 'approved',
        is_public boolean default true, seo_indexable boolean default true,
        safety_gated boolean default false, gated_location_private boolean default false,
        needs_attention boolean default false, sensitivity_flags jsonb,
        field_provenance jsonb default '{}', description_i18n jsonb default '{}',
        website text default 'https://queersocialclub.com/events/test', title text default 'Keep me'
      );
      create table event_sources(id uuid primary key,event_id uuid,payload jsonb);
      create table content_translations(table_name text,record_id uuid,field_name text,status text);
      create table translation_jobs(entity_type text,entity_id uuid,field text,status text);
      create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
      create function simulate_source_change() returns trigger language plpgsql as $$
      begin
        new.description_i18n := '{}';
        update content_translations set status='stale' where record_id=new.id and field_name='description';
        if new.id='${id(9)}' then new.title := 'unrelated change'; end if;
        if new.id='${id(10)}' then update event_sources set payload='{}' where event_id=new.id; end if;
        return new;
      end $$;
      create trigger source_change before update of description on events for each row
        execute function simulate_source_change();
    `);
    const count = 17;
    for (let n = 1; n <= count + 1; n++) {
      await db.query('insert into events(id,description,updated_at) values ($1,$2,$3)', [
        id(n),
        n === 4 ? other : original,
        version,
      ]);
      if (n !== 16)
        await db.query('insert into event_sources values ($1,$2,\'{"original":true}\')', [
          id(100 + n),
          id(n),
        ]);
    }
    await db.exec(`
      update events set updated_at='2026-12-29T13:07:00Z' where id='${id(2)}';
      update events set safety_gated=true where id='${id(3)}';
      update events set description_i18n='{"de":"Übersetzung"}' where id='${id(5)}';
      insert into content_translations values ('events','${id(6)}','description','stale');
      insert into translation_jobs values ('events','${id(7)}','description','running');
      update events set duplicate_of_id='${id(1)}' where id='${id(8)}';
      update events set is_public=false where id='${id(11)}';
      update events set field_provenance='{"description":{"manual":true}}' where id='${id(12)}';
      update events set gated_location_private=true where id='${id(13)}';
      update events set website='https://queersocialclub.com.evil.test/' where id='${id(14)}';
      update events set review_status='pending' where id='${id(15)}';
    `);
    const manifest = Array.from({ length: count }, (_, i) => {
      const n = i + 1;
      const before = n === 4 ? other : original;
      return (
        "    ('" +
        id(n) +
        "'::uuid, '" +
        (n === 17 ? hash('stale') : hash(before)) +
        "', '" +
        hash(plain) +
        "', '" +
        version +
        "'::timestamptz)"
      );
    }).join(',\n');
    const fixture = migration.replace(
      /(FOR candidate IN SELECT \* FROM \(VALUES\n)[\s\S]*?(\n {2}\) AS snapshot)/,
      '$1' + manifest + '$2',
    );
    const before = (await db.query('select * from events order by id')).rows;
    const sources = (await db.query('select * from event_sources order by id')).rows;
    await db.exec(fixture);
    const after = (await db.query('select * from events order by id')).rows;
    expect(after[0]).toMatchObject({ description: plain, title: 'Keep me' });
    expect(after.slice(1)).toEqual(before.slice(1));
    expect((await db.query('select * from event_sources order by id')).rows).toEqual(sources);
    expect(
      (await db.query('select entity_id,previous_value,next_value from admin_review_repairs')).rows,
    ).toMatchObject([
      {
        entity_id: id(1),
        previous_value: { description: original, md5: hash(original) },
        next_value: { description: plain, md5: hash(plain) },
      },
    ]);
    await db.exec(fixture);
    expect((await db.query('select count(*)::int n from admin_review_repairs')).rows).toEqual([
      { n: 1 },
    ]);
    expect((await db.query('select status from content_translations')).rows).toEqual([
      { status: 'stale' },
    ]);
    expect((await db.query('select status from translation_jobs')).rows).toEqual([
      { status: 'running' },
    ]);
  } finally {
    await db.close();
  }
}, 30000);
