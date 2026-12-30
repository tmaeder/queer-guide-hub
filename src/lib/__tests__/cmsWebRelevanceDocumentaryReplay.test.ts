import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Historical replay only: fake cron records declarations, has no launcher or
// network extension, and never executes scheduled command text.
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const file = 'supabase/migrations/99991798670021_cms_web_relevance.sql';
const original = read(file);
const setup = `create schema api_private; create schema cron; create role anon; create role authenticated; create role service_role; 
create table api_private.cms_relevance(source_table text not null,source_id uuid not null,record_label text,score smallint,reason text,updated_at timestamptz not null default now(),primary key(source_table,source_id)); 
alter table api_private.cms_relevance enable row level security;
create table public.cms_quality(source_table text,source_id uuid,state text);
create table public.cms_quality_inbox(source_table text,source_id uuid,version text,state text,output jsonb,checked_at timestamptz,decided_at timestamptz,cases jsonb,has_cases boolean);
create view public.cms_relevance as select source_table,source_id,record_label,updated_at,score::int as score,reason from api_private.cms_relevance;
create view public.cms_relevance_inbox as select r.*,q.version,q.state,q.output,q.checked_at,q.decided_at,q.cases,q.has_cases from public.cms_relevance r left join public.cms_quality_inbox q using(source_table,source_id);
create table cron.synthetic_declaration(name text,schedule text,command text);
create function cron.schedule(t text,s text,c text) returns bigint language sql as $$ insert into cron.synthetic_declaration values(t,s,c) returning 1::bigint $$;
create table public.admin_automations(slug text,name text,description text,managed_by text,enabled boolean,trigger jsonb,conditions jsonb,action jsonb,schedule text,lifecycle_state text);
create table public.cities(id uuid,name text);
create table api_private.directory_decisions(kind text,entity_id uuid,evidence jsonb);
create table public.guide_picks(guide_id uuid,source_urls text[],is_orphaned boolean,position int);
create table public.guide_sections(guide_id uuid,body_md text,position int);
create table public.tag_sources(tag_id uuid,source_url text,rejected_at timestamptz,is_public boolean,verified_at timestamptz);
create table public.events(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.festivals(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.cms_landmarks(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.organizations(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.personalities(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.news_articles(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.marketplace_listings(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.milestones(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.guides(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);
create table public.unified_tags(id uuid primary key, name text,title text,safety_gated boolean,is_public boolean,visibility text,review_status text,status text,duplicate_of_id uuid,gated_location_private boolean,website text,ticket_url text,event_type text,city text,city_id uuid,data_source text,lgbti_connection_source text,website_url text,wikipedia_url text,canonical_url text,url text,external_url text,sources jsonb,intro_md text,publication_role text);`;

describe('historical cms-web-relevance documentary replay', () => {
  it('retains exact original bytes and records only three inert schedules', async () => {
    expect(createHash('sha256').update(original).digest('hex')).toBe(
      '5a07f678e8feadc374513b2641234181286c66fe7b520fadbe2ecdc8405ad26f',
    );
    const db = new PGlite();
    try {
      await db.exec(setup);
      await db.exec(original);
      const jobs = (
        await db.query('select name,schedule,command from cron.synthetic_declaration order by name')
      ).rows;
      expect(jobs).toEqual([
        {
          name: 'cms-web-linked-sources',
          schedule: '20 3 * * *',
          command:
            "update api_private.cms_relevance set web_revision=null where source_table in ('unified_tags','guides')",
        },
        {
          name: 'cms-web-stage',
          schedule: '* * * * *',
          command: 'select api_private.stage_web_relevance()',
        },
        {
          name: 'cms_web_relevance',
          schedule: '* * * * *',
          command: "select public.job_enqueue_automation('cms_web_relevance')",
        },
      ]);
      const noWorker = (
        await db.query(
          "select to_regnamespace('net') is null as no_net, to_regprocedure('public.job_enqueue_automation(text)') is null as no_worker",
        )
      ).rows[0];
      expect(noWorker).toEqual({ no_net: true, no_worker: true });
      expect(
        (await db.query('select count(*)::int as n from api_private.cms_relevance')).rows[0],
      ).toEqual({ n: 0 });
    } finally {
      await db.close();
    }
  }, 60_000);

  it('keeps the actual local launcher off before loading and throughout replay', () => {
    const script = read('scripts/ci/prepare-local-db.sh');
    const container = read('scripts/ci/local-cron-container.mjs');
    const switchSql = read('scripts/ci/disable-local-cron-launcher.sql');
    const markers = [
      'LOCAL_CONTAINER_ID=$(node scripts/ci/local-cron-container.mjs disable',
      'Local cron launcher could not be isolated',
      'scripts/ci/db-snapshot.sh load',
      'Local snapshot changed cron isolation',
      'Local cron isolation changed before migration replay',
      'Local cron isolation changed during replay',
    ].map((marker) => script.indexOf(marker));
    expect(markers.every((pos) => pos >= 0)).toBe(true);
    expect(markers.every((pos, i) => i === 0 || pos > markers[i - 1])).toBe(true);
    expect(container).toContain("current_setting('cron.launch_active_jobs',true)");
    expect(container).toContain(
      "requireValue(result === 'off', 'Local cron launcher isolation not verified')",
    );
    expect(switchSql).toContain("alter system set cron.launch_active_jobs='off'");
    expect(original).not.toMatch(/net\.http_|http_post\(|cron\.launch_active_jobs|alter system/i);
  });
});
