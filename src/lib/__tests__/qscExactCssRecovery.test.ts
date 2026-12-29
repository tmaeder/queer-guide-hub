import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (name: string) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');
const originalPlain = read('99991798549900_review_qsc_exact_css_suffix');
const originalTranslated = read('99991798549901_review_qsc_exact_css_translated');
const recovery = read('99991798553525_review_qsc_exact_css_recovery');
const base = read('99991795262696_translation_nas_queue');
const wrapper = read('99991798536547_event_translation_wrapper_equivalence');
const sourceFunction = (name: string) => {
  const start = base.indexOf('create or replace function public.' + name + '(');
  const end = base.indexOf('$$;', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return base.slice(start, end + 3);
};
const hash = (s: string) => createHash('md5').update(s).digest('hex');
const id = (n: number) => 'fa000000-0000-0000-0000-' + String(n).padStart(12, '0');
const version = '2026-12-29T13:06:00Z';
const css =
  '#block-ID { --stroke-style: none;--stroke-thickness: 2px; --tweak-text-block-stroke-color: hsla(var(--black-hsl), 1) ; } #block-ID .sqs-html-content { --tweak-text-block-padding: 6% 6% 6% 6%; --tweak-text-block-padding: initial; } #block-ID { mix-blend-mode: var(--tweak-text-block-blend ); border-radius: var(--tweak-text-block-radius); } #block-ID { --tweak-text-block-radius: 0px 0px 0px 0px; } #block-ID { --tweak-text-block-blend : normal; } #block-ID { --blur-value: blur(15px);} @media screen and (max-width: 767px) { #block-ID { } } @media screen and (max-width: 767px) { #block-ID .sqs-html-content { } } @media screen and (max-width: 767px) { } #block-ID { --opacity: 100%; --translate-x: 0px; --translate-y: 0px; --rotation: 0deg; --scale-x: 100%; --scale-y: 100%; --skew-x: 0deg; --skew-y: 0deg; --origin-x: 50%; --origin-y: 50%; --block-transform: none; opacity: var(--opacity, 1); transform: var(--block-transform); transform-origin: var(--origin-x) var(--origin-y); }';
const plain = 'Original event information.';
const original = plain + ' ' + css;
const oldMap = { de: 'Deutsche Fassung ' + css, fr: 'Texte français', ja: '日本語 ' + css };
const newMap = { de: 'Deutsche Fassung', fr: 'Texte français', ja: '日本語' };
const manifest = (s: string) =>
  [...s.matchAll(/FOR candidate IN SELECT \* FROM \(VALUES\n([\s\S]*?)\n {2}\) AS snapshot/g)].map(
    (m) => m[1],
  );
const fixtureManifest = (s: string, values: string[]) =>
  s.replace(
    /(FOR candidate IN SELECT \* FROM \(VALUES\n)[\s\S]*?(\n {2}\) AS snapshot)/,
    '$1' + values.join(',\n') + '$2',
  );

it('reuses only the original exact manifests, without changing or suppressing triggers', () => {
  expect(manifest(recovery)).toEqual([manifest(originalPlain)[0], manifest(originalTranslated)[0]]);
  expect(recovery.match(/'::uuid, /g)).toHaveLength(88);
  expect(recovery).not.toMatch(
    /disable trigger|session_replication_role|set_config|create or replace function/i,
  );
  expect(hash(css)).toBe('ae44cb7d049a8152d84af1a3b7e10cbd');
});

it('reproduces the original rollback and permits only the ordinary audited refresh on exact plain and translated rows', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create schema api_private;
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
        field_provenance jsonb default '{}', website text default 'https://queersocialclub.com/events/test',
        tags text[] default array['music'],
        enrichment_status jsonb default '{"tagging_v1":{"version":1,"previous_tags":["music"],"raw_input":["music"],"previous_assignments":[],"manual_added":[],"processed_at":"2026-12-01T00:00:00+00:00","evidence":{"music":{"excerpt":"Evidence"}}},"other":{"keep":true}}'
      );
      create table event_sources(id uuid primary key,event_id uuid,payload jsonb);
      create table content_translations(table_name text,record_id uuid,field_name text,language text,
        value text,status text,source_hash text,editorial_reviewed_value text,updated_at timestamptz default now());
      create table translation_jobs(entity_type text,entity_id uuid,field text,target_lang text,source_hash text,
        status text default 'pending',priority int default 0,updated_at timestamptz default now());
      create unique index pending_job on translation_jobs(entity_type,entity_id,field,target_lang) where status='pending';
      create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
      create table unified_tag_assignments(id uuid,entity_type text,entity_id uuid,evidence jsonb);
      create table tag_suggestions(id uuid,entity_type text,entity_id uuid,status text);
      create table event_quality_issues(id uuid,event_id uuid,status text);
      create table event_quality_current(event_id uuid primary key,details jsonb);
      create table review_queue(id uuid,entity_type text,entity_id uuid,status text);
      create table content_import_findings(entity_table text,entity_id uuid,issue text);
      create table guide_picks(entity_type text,entity_id uuid);
      create table cms_quality(source_table text,source_id uuid,source jsonb,version uuid default gen_random_uuid(),
        state text default 'pending',decision text,decided_by uuid,decided_at timestamptz,checked_at timestamptz,output jsonb,protected_revision text,
        requested boolean default false,publication_requested boolean default false,attempts int default 0,due_at timestamptz default now(),updated_at timestamptz default now(),
        primary key(source_table,source_id));
      create table api_private.event_description_jobs(event_id uuid primary key,state text,stage text,attempts int,issues text[],
        priority int,available_at timestamptz,updated_at timestamptz,source_repair_evidence jsonb,source_repair_attempted_at timestamptz);
      -- The deployed tag trigger rebuilds metadata on description change. Its
      -- final jsonb_build_object always sets processed_at=now(). Model that
      -- observed normal side effect without stubbing out the guard; inject
      -- unrelated changes separately to prove that they still roll back.
      create function tag_refresh_fixture() returns trigger language plpgsql as $$
      begin
        new.enrichment_status := new.enrichment_status || jsonb_build_object('tagging_v1',
          (new.enrichment_status->'tagging_v1') || jsonb_build_object('processed_at',now()));
        if new.id = '${id(6)}' then
          new.enrichment_status := jsonb_set(new.enrichment_status,'{tagging_v1,evidence}', '{}'::jsonb);
        elsif new.id = '${id(17)}' then
          new.enrichment_status := jsonb_set(new.enrichment_status,'{other}', '{}'::jsonb);
        elsif new.id = '${id(14)}' then
          new.description_i18n := '{}';
        end if;
        return new;
      end $$;
      create trigger zz_tag_refresh before update of description on events for each row execute function tag_refresh_fixture();

      -- Model the normal CMS snapshot refresh (source-version change queues a
      -- pending check, never approves/publishes it). The actual enqueue job
      -- body below is the normal source-trigger transition.
      create function api_private.quality_snapshot(r jsonb) returns jsonb language sql immutable as $$
        select jsonb_build_object('title',r->'title','description',r->'description','website',r->'website')
      $$;
      create function quality_refresh_fixture() returns trigger language plpgsql as $$
      begin
        insert into cms_quality(source_table,source_id,source)
        values ('events',new.id,api_private.quality_snapshot(to_jsonb(new)))
        on conflict (source_table,source_id) do update
        set source=excluded.source,version=excluded.version,due_at=now(),updated_at=now(),attempts=0,
          decision=null,decided_at=null,decided_by=null;
        return new;
      end $$;
      create trigger quality_refresh after update of description on events for each row execute function quality_refresh_fixture();
      create function api_private.enqueue_event_description() returns trigger language plpgsql as $$
      begin
        insert into api_private.event_description_jobs(event_id,state,stage,attempts,issues,priority,available_at,updated_at)
         values(new.id,'pending','pending',0,'{}',case when new.status='active' then 10 else 0 end,now(),now())
         on conflict(event_id) do update set state='pending',stage='pending',attempts=0,
         issues='{}',priority=excluded.priority,available_at=now(),updated_at=now(),source_repair_evidence=null;
        return new;
      end $$;
      create trigger job_refresh after update of description on events for each row execute function api_private.enqueue_event_description();
      create function unexpected_side_effect_fixture() returns trigger language plpgsql as $$
      begin
        if new.id = '${id(7)}' then update unified_tag_assignments set evidence='{}' where entity_id=new.id;
        elsif new.id = '${id(8)}' then update tag_suggestions set status='approved' where entity_id=new.id;
        elsif new.id = '${id(9)}' then update event_quality_issues set status='resolved' where event_id=new.id;
        elsif new.id = '${id(15)}' then update cms_quality set decision='approved' where source_id=new.id;
        elsif new.id = '${id(16)}' then update api_private.event_description_jobs set state='done' where event_id=new.id;
        elsif new.id = '${id(18)}' then update event_sources set payload='{}' where event_id=new.id;
        end if;
        return new;
      end $$;
      create trigger z_unexpected after update of description on events for each row execute function unexpected_side_effect_fixture();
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
    const mapHashes = (
      await db.query<{ before: string; after: string }>(
        'select md5($1::jsonb::text) before,md5($2::jsonb::text) after',
        [oldMap, newMap],
      )
    ).rows[0];
    const translatedIds = new Set([2, 12, 13, 14]);
    for (let n = 1; n <= 22; n++) {
      const map = translatedIds.has(n)
        ? n === 13
          ? { ...oldMap, fr: 'Nouvelle version' }
          : oldMap
        : {};
      await db.query(
        'insert into events(id,description,updated_at,description_i18n) values($1,$2,$3,$4)',
        [id(n), n === 21 ? original + ' extra text' : original, version, map],
      );
      if (n !== 5)
        await db.query('insert into event_sources values($1,$2,\'{"original":true}\')', [
          id(100 + n),
          id(n),
        ]);
      await db.query(
        "insert into unified_tag_assignments values($1,'event',$2,'{\"keep\":true}')",
        [id(200 + n), id(n)],
      );
      await db.query("insert into tag_suggestions values($1,'events',$2,'pending')", [
        id(300 + n),
        id(n),
      ]);
      await db.query("insert into event_quality_issues values($1,$2,'open')", [id(400 + n), id(n)]);
      await db.query('insert into event_quality_current values($1,\'{"keep":true}\')', [id(n)]);
      await db.query("insert into review_queue values($1,'event',$2,'pending')", [
        id(500 + n),
        id(n),
      ]);
      await db.query(
        `insert into api_private.event_description_jobs values($1,$2,'editorial',2,array['numeric_fact_changed'],10,now(),now(),null,null)`,
        [id(n), n === 2 ? 'editorial' : n === 11 ? 'running' : 'done'],
      );
    }
    await db.exec(`
      update events set updated_at='2026-12-29T13:07:00Z' where id='${id(3)}';
      update events set safety_gated=true where id='${id(4)}';
      update events set duplicate_of_id='${id(1)}' where id='${id(20)}';
      insert into cms_quality(source_table,source_id,source) values('events','${id(2)}','{}');
      insert into cms_quality(source_table,source_id,source,decision) values('events','${id(10)}','{}','approved');
      insert into content_translations(table_name,record_id,field_name,language,value,status)
        values ('events','${id(12)}','description','de','reviewed','published');
      insert into admin_review_repairs values ('event','${id(22)}','Remove exact terminal QSC CSS artifact (snapshot 2026-12-29)','{}','{}');
    `);
    const values = (n: number) =>
      " ('" +
      id(n) +
      "'::uuid, '" +
      hash(n === 21 ? original + ' extra text' : original) +
      "', '" +
      hash(plain) +
      "', '" +
      version +
      "'::timestamptz)";
    const translationRows = [...translatedIds].map(
      (n) => values(n).slice(0, -1) + ", '" + mapHashes.before + "', '" + mapHashes.after + "')",
    );
    const plainRows = Array.from({ length: 22 }, (_, i) => i + 1)
      .filter((n) => !translatedIds.has(n) && n !== 19)
      .map(values);
    const translatedRows = translationRows.map((v) => v.slice(0, -1) + ', 3)');
    const translatedOriginalFixture = originalTranslated.replace(
      /(select 1 from \(values\n)[\s\S]*?(\n {9}\) s\(id,)/,
      '$1' + translationRows.join(',\n') + '$2',
    );
    const protectedTables = [
      'events',
      'event_sources',
      'unified_tag_assignments',
      'tag_suggestions',
      'event_quality_issues',
      'event_quality_current',
      'review_queue',
      'content_translations',
      'translation_jobs',
      'cms_quality',
      'api_private.event_description_jobs',
      'admin_review_repairs',
    ];
    const snapshots = async () => {
      const out: Record<string, unknown[]> = {};
      for (const t of protectedTables)
        out[t] = (
          await db.query('select to_jsonb(t) row from ' + t + ' t order by to_jsonb(t)')
        ).rows;
      return out;
    };
    const before = await snapshots();
    await db.exec(fixtureManifest(originalPlain, plainRows));
    await db.exec(fixtureManifest(translatedOriginalFixture, translatedRows));
    expect(await snapshots()).toEqual(before); // original strict comparator rolls back the normal timestamp
    const recoveryFixture = recovery.replace(
      /(FOR candidate IN SELECT \* FROM \(VALUES\n)[\s\S]*?(\n {2}\) AS snapshot)/g,
      (_m, a, b, offset) =>
        a +
        (offset < recovery.indexOf('DO $repair$', recovery.indexOf('DO $repair$') + 1)
          ? plainRows
          : translatedRows
        ).join(',\n') +
        b,
    );
    const events = (await db.query('select * from events order by id')).rows;
    const jobs = (
      await db.query('select * from api_private.event_description_jobs order by event_id')
    ).rows;
    await db.exec(recoveryFixture);
    const actual = (await db.query('select * from events order by id')).rows;
    expect(actual[0]).toMatchObject({ description: plain, description_i18n: {}, tags: ['music'] });
    expect(actual[1]).toMatchObject({
      description: plain,
      description_i18n: newMap,
      tags: ['music'],
    });
    expect(actual.slice(2)).toEqual(events.slice(2));
    for (const t of [
      'event_sources',
      'unified_tag_assignments',
      'tag_suggestions',
      'event_quality_issues',
      'event_quality_current',
      'review_queue',
      'content_translations',
      'translation_jobs',
    ]) {
      expect((await snapshots())[t]).toEqual(before[t]);
    }
    const newJobs = (
      await db.query('select * from api_private.event_description_jobs order by event_id')
    ).rows;
    expect(newJobs.slice(2)).toEqual(jobs.slice(2));
    expect(newJobs[0]).toMatchObject({
      state: 'pending',
      stage: 'pending',
      attempts: 0,
      issues: [],
    });
    expect(newJobs[1]).toMatchObject({
      state: 'pending',
      stage: 'pending',
      attempts: 0,
      issues: [],
    });
    const audit = (
      await db.query(
        'select previous_value,next_value from admin_review_repairs where entity_id in ($1,$2) order by entity_id',
        [id(1), id(2)],
      )
    ).rows;
    expect(audit).toMatchObject([
      {
        previous_value: {
          md5: hash(original),
          event_description_job: { state: 'done', issues: ['numeric_fact_changed'] },
        },
        next_value: {
          md5: hash(plain),
          event_description_job: { state: 'pending' },
          cms_quality: { state: 'pending', decision: null },
        },
      },
      {
        previous_value: {
          md5: hash(original),
          description_i18n: oldMap,
          event_description_job: { state: 'editorial' },
        },
        next_value: {
          md5: hash(plain),
          description_i18n: newMap,
          event_description_job: { state: 'pending' },
          cms_quality: { state: 'pending', decision: null },
        },
      },
    ]);
    await db.exec(recoveryFixture);
    expect((await db.query('select count(*)::int n from admin_review_repairs')).rows).toEqual([
      { n: 3 },
    ]);
  } finally {
    await db.close();
  }
}, 30000);
