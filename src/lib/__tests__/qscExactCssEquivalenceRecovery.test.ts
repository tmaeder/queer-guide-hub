import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it, expect } from 'vitest';
import assert from 'node:assert/strict';
const dir=resolve(process.cwd(),'supabase/migrations');
const original=readFileSync(resolve(dir,'99991798571300_review_qsc_exact_css_recovery.sql'),'utf8');
const recovery=readFileSync(resolve(dir,'99991798587840_review_qsc_exact_css_equivalence_recovery.sql'),'utf8');
const orig="CREATE OR REPLACE FUNCTION api_private.invalidate_changed_event_location_review()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public', 'pg_temp'\nAS $function$\nbegin\n if row(new.title,new.description,new.address,new.venue_name,new.venue_id,new.city_id,new.country_id,\n        new.latitude,new.longitude,new.start_date,new.end_date,new.data_source,new.external_id,\n        new.website,new.ticket_url,api_private.event_location_review_provenance(new.field_provenance))\n  is distinct from\n    row(old.title,old.description,old.address,old.venue_name,old.venue_id,old.city_id,old.country_id,\n        old.latitude,old.longitude,old.start_date,old.end_date,old.data_source,old.external_id,\n        old.website,old.ticket_url,api_private.event_location_review_provenance(old.field_provenance))\n then\n  update public.event_quality_issues set status='resolved',resolved_at=now()\n  where event_id=new.id and issue_code='NAMED_VENUE_UNLINKED' and status='accepted';\n end if;\n return new;\nend;\n$function$\n";
const prov="CREATE OR REPLACE FUNCTION api_private.event_location_review_provenance(p_provenance jsonb)\n RETURNS jsonb\n LANGUAGE sql\n IMMUTABLE\n SET search_path TO ''\nAS $function$\n select coalesce(jsonb_object_agg(key,case when jsonb_typeof(value)='object'\n  then value-array['at','by','updated_at','checked_at','reviewed_at','assessed_at'] else value end),'{}'::jsonb)\n from jsonb_each(case when jsonb_typeof(p_provenance)='object' then p_provenance else '{}'::jsonb end)\n where key=any(array['venue_name','venue_id','address','city_id','country_id','latitude','longitude',\n  'venue_scope','location','source','data_source','external_id','website','ticket_url']);\n$function$\n";
const translation="CREATE OR REPLACE FUNCTION public.trg_translation_source_changed()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public'\nAS $function$\ndeclare\n  v_field   text;\n  v_col     text;\n  v_new     text;\n  v_locales text[];\nbegin\n  for v_field in\n    select f from unnest(array['title', 'description']) f\n    where public.translation_is_source_field(TG_TABLE_NAME, f)\n  loop\n    continue when (to_jsonb(old) ->> v_field) is not distinct from (to_jsonb(new) ->> v_field);\n    v_col := v_field || '_i18n';\n    v_new := to_jsonb(new) ->> v_field;\n\n    -- Snapshot-bound QSC CSS-only equivalence for four legacy event locale maps.\n    if TG_TABLE_NAME = 'events' and v_field = 'description'\n       and auth.uid() is null\n       and exists (\n         select 1 from (values\n         ('0a250df8-3ba7-4817-a7e7-53224ed9e954'::uuid, '60bda7ce692d636370564e2e44982c18', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 06:05:43.018573+00'::timestamptz, 'a73e90e74909db3331dc300ff958b580', 'e6b9177689f010791e122ca07773db74'),\n         ('1178f5c8-ee1f-4be1-bad1-bbf2ab8807da'::uuid, 'e5ab4e3d2e214c51a9df0802e49bd368', 'f7d1c9d96bab4e7b99d1ea7217a672da', '2026-12-22 16:02:41.574614+00'::timestamptz, '2da2a351e38b4e63e0645c900bc415a9', 'a33b791e1ea77291ffb91783cab7c5a3'),\n         ('1456d19f-3ae6-4052-a4d2-476e3cb180cf'::uuid, 'dd3a3e94e829a462164ab37a8b377414', 'c125f4480813d4c781c628f3f286d165', '2026-12-28 18:08:12.611599+00'::timestamptz, '93688c7d4e2f8d1d1eb62de7db20d864', '93688c7d4e2f8d1d1eb62de7db20d864'),\n         ('14a619d9-1165-4285-acb8-b7ea1618b53c'::uuid, '94dc14e03f6af72314b027712a7b41a2', '045deacf3f4a83654bb7fb66b54b4eca', '2026-12-21 05:16:25.938695+00'::timestamptz, '533a839fe37394c7d5b7c4367aa74952', 'c740995dea942081218037e6d5f2014a')\n         ) s(id, before_md5, after_md5, version_at, map_before_md5, map_after_md5)\n         where old.id = s.id and (to_jsonb(old)->>'updated_at')::timestamptz = s.version_at\n           and md5(to_jsonb(old)->>v_field) = s.before_md5 and md5(v_new) = s.after_md5\n           and md5((to_jsonb(old)->v_col)::text) = s.map_before_md5\n           and md5((to_jsonb(new)->v_col)::text) = s.map_after_md5\n       )\n       and not exists (select 1 from public.content_translations\n         where table_name = TG_TABLE_NAME and record_id = new.id and field_name = v_field)\n       and not exists (select 1 from public.translation_jobs\n         where entity_type = TG_TABLE_NAME and entity_id = new.id and field = v_field)\n       and strpos(to_jsonb(old)->>v_field, '#block-') > 1\n       and v_new = btrim(left(to_jsonb(old)->>v_field, strpos(to_jsonb(old)->>v_field,'#block-')-1))\n       and md5(regexp_replace(regexp_replace(\n         substring(to_jsonb(old)->>v_field from strpos(to_jsonb(old)->>v_field,'#block-')),\n         '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))\n           = 'ae44cb7d049a8152d84af1a3b7e10cbd'\n       and jsonb_typeof(to_jsonb(old)->v_col) = 'object'\n       and jsonb_typeof(to_jsonb(new)->v_col) = 'object'\n       and not exists (\n         select 1 from jsonb_each(case when jsonb_typeof(to_jsonb(old)->v_col) = 'object' then to_jsonb(old)->v_col else '{}'::jsonb end) v\n         where jsonb_typeof(v.value) <> 'string'\n       )\n       and not exists (\n         select 1 from jsonb_each_text(case when jsonb_typeof(to_jsonb(old)->v_col) = 'object' then to_jsonb(old)->v_col else '{}'::jsonb end) v\n         where strpos(v.value,'#block-') > 0\n           and (btrim(left(v.value,strpos(v.value,'#block-')-1)) = ''\n             or md5(regexp_replace(regexp_replace(substring(v.value from strpos(v.value,'#block-')),\n               '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))\n                 is distinct from 'ae44cb7d049a8152d84af1a3b7e10cbd')\n       )\n       and (to_jsonb(new)->v_col) = (\n         select jsonb_object_agg(v.key, case when strpos(v.value,'#block-') > 0\n           then btrim(left(v.value,strpos(v.value,'#block-')-1)) else v.value end)\n         from jsonb_each_text(case when jsonb_typeof(to_jsonb(old)->v_col) = 'object' then to_jsonb(old)->v_col else '{}'::jsonb end) v\n       ) then\n      -- Only literal CSS is removed; the same 36 legacy locale texts remain.\n      -- Current reviewed translations/jobs are categorically excluded above.\n      continue;\n    end if;\n\n    -- Narrow, system-only wrapper removal; do not try to prove arbitrary\n    -- HTML equivalence or turn source edits into translation approval.\n    if TG_TABLE_NAME = 'events' and v_field = 'description'\n       and auth.uid() is null\n       and v_new is not null and v_new <> '' and v_new = btrim(v_new)\n       and v_new !~ '[<>]' and v_new !~ '[[:cntrl:]]'\n       and v_new !~ '&(#([0-9]+|[xX][0-9A-Fa-f]+)|[A-Za-z][A-Za-z0-9]+);'\n       and to_jsonb(old) ->> v_field = '<p>' || v_new || '</p>'\n       and (to_jsonb(new) -> v_col) is not distinct from (to_jsonb(old) -> v_col) then\n      update public.content_translations\n         set source_hash = public.translation_hash(v_new), updated_at = now()\n       where table_name = TG_TABLE_NAME and record_id = new.id and field_name = v_field\n         and status <> 'stale'\n         and source_hash = public.translation_hash(to_jsonb(old) ->> v_field);\n      -- Rebind only waiting jobs carrying this exact old hash. Running,\n      -- completed or unrelated jobs retain their original receipt/claim.\n      update public.translation_jobs\n         set source_hash = public.translation_hash(v_new), updated_at = now()\n       where entity_type = TG_TABLE_NAME and entity_id = new.id and field = v_field\n         and status = 'pending'\n         and source_hash = public.translation_hash(to_jsonb(old) ->> v_field);\n      continue;\n    end if;\n\n    select coalesce(array_agg(distinct l), '{}') into v_locales from (\n      select k as l from jsonb_object_keys(\n        case when jsonb_typeof(to_jsonb(old) -> v_col) = 'object' then to_jsonb(old) -> v_col else '{}'::jsonb end) k\n      union\n      select language from public.content_translations\n      where table_name = TG_TABLE_NAME and record_id = new.id and field_name = v_field\n    ) s where l = any (public.translation_locales());\n\n    -- Readers fall back to the new original immediately; the old text survives\n    -- in the ledger as `stale`.\n    new := jsonb_populate_record(new, jsonb_build_object(v_col, '{}'::jsonb));\n    update public.content_translations\n       set status = 'stale', updated_at = now()\n     where table_name = TG_TABLE_NAME and record_id = new.id and field_name = v_field\n       and status <> 'stale';\n\n    if btrim(coalesce(v_new, '')) <> '' and cardinality(v_locales) > 0 then\n      insert into public.translation_jobs (entity_type, entity_id, field, target_lang, source_hash, priority)\n      select TG_TABLE_NAME, new.id, v_field, l, public.translation_hash(v_new), 90\n      from unnest(v_locales) l\n      on conflict (entity_type, entity_id, field, target_lang) where status = 'pending'\n      do update set source_hash = excluded.source_hash, updated_at = now();\n    end if;\n  end loop;\n  return new;\nend $function$\n";
const enqueue="CREATE OR REPLACE FUNCTION api_private.enqueue_event_description()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''\nAS $function$\nbegin\n  if nullif(btrim(NEW.description),'') is null then\n    delete from api_private.event_description_jobs where event_id=NEW.id;\n    return NEW;\n  end if;\n  insert into api_private.event_description_jobs(event_id,priority)\n    values(NEW.id,case when NEW.status='active' then 10 else 0 end)\n    on conflict(event_id) do update set state='pending',stage='pending',attempts=0,\n      issues='{}',priority=excluded.priority,available_at=now(),updated_at=now(),source_repair_evidence=null;\n  return NEW;\nend $function$\n";
const css="#block-ID { --stroke-style: none;--stroke-thickness: 2px; --tweak-text-block-stroke-color: hsla(var(--black-hsl), 1) ; } #block-ID .sqs-html-content { --tweak-text-block-padding: 6% 6% 6% 6%; --tweak-text-block-padding: initial; } #block-ID { mix-blend-mode: var(--tweak-text-block-blend ); border-radius: var(--tweak-text-block-radius); } #block-ID { --tweak-text-block-radius: 0px 0px 0px 0px; } #block-ID { --tweak-text-block-blend : normal; } #block-ID { --blur-value: blur(15px);} @media screen and (max-width: 767px) { #block-ID { } } @media screen and (max-width: 767px) { #block-ID .sqs-html-content { } } @media screen and (max-width: 767px) { } #block-ID { --opacity: 100%; --translate-x: 0px; --translate-y: 0px; --rotation: 0deg; --scale-x: 100%; --scale-y: 100%; --skew-x: 0deg; --skew-y: 0deg; --origin-x: 50%; --origin-y: 50%; --block-transform: none; opacity: var(--opacity, 1); transform: var(--block-transform); transform-origin: var(--origin-x) var(--origin-y); }";
const h=(s:string)=>createHash('md5').update(s).digest('hex');
assert.equal(h(css),'ae44cb7d049a8152d84af1a3b7e10cbd');
const id=(n:number)=>'fa000000-0000-0000-0000-'+String(n).padStart(12,'0');
const plain='Synthetic event information.', dirty=plain+' '+css, version='2026-12-29T13:06:00Z';
const oldMap={de:'Synthetic translated '+css,fr:'Unchanged translation'},newMap={de:'Synthetic translated',fr:'Unchanged translation'};
const q=(x:unknown)=>"'"+String(x).replaceAll("'","''")+"'";
const issue='Default deny: automated research could not verify this proposal (missing_action_candidate). Nothing was published or changed; a new source reopens it.';
it('preserves exact 85 original manifest rows only, with no production guard relaxation',()=> {
  const ids=(s:string)=>[...s.matchAll(/FOR candidate IN SELECT \* FROM \(VALUES\n([\s\S]*?)\n {2}\) AS snapshot/g)].flatMap(x=>[...x[1].matchAll(/'([a-f0-9-]{36})'::uuid/g)].map(m=>m[1]));
  const old=ids(original), next=ids(recovery);
  expect(old).toHaveLength(88);
  expect(next).toHaveLength(85);
  expect(new Set(next).size).toBe(85);
  expect(next).toEqual(old.filter(x=>!['4788d46a-daba-4ea6-ab73-49fd517cfdc1','01647069-a876-402c-b315-eb0ac8e2a953','e6a82247-9de6-4d26-8d1e-bd4c2758f90c'].includes(x)));
  expect(recovery).toContain("md5(prior_def) <> 'c5a4c2c2ec02c567f07fc70e6952a428'");
  expect(recovery).toContain('after_meta IS DISTINCT FROM prior_meta');
  expect(recovery).not.toMatch(/disable trigger|session_replication_role|set_config/i);
});
it('reproduces native rollback, repairs only exact CSS equivalence, and restores native decisions outside the transaction',async()=>{
const db=await PGlite.create();
try {
await db.exec(`
create schema auth;create schema api_private;
create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
create table public.events(id uuid primary key,title text default 'Synthetic',description text,updated_at timestamptz,
title_i18n jsonb default '{}',description_i18n jsonb default '{}',duplicate_of_id uuid,status text default 'active',review_status text default 'approved',
is_public bool default true,seo_indexable bool default true,safety_gated bool default false,gated_location_private bool default false,needs_attention bool default false,sensitivity_flags jsonb,
field_provenance jsonb default '{}',website text default 'https://queersocialclub.com/events/test',tags text[] default array['music'],
enrichment_status jsonb default '{"tagging_v1":{"previous_tags":["music"],"manual_added":[],"processed_at":"2026-12-01T00:00:00+00:00","evidence":{"music":{"excerpt":"Synthetic evidence"}}}}',
address text,venue_name text,venue_id uuid,city_id uuid,country_id uuid,latitude numeric,longitude numeric,start_date timestamptz,end_date timestamptz,data_source text,external_id text,ticket_url text);
create table public.event_sources(id uuid primary key,event_id uuid references public.events(id),payload jsonb);
create table public.content_translations(table_name text,record_id uuid,field_name text,language text,value text,status text,source_hash text,updated_at timestamptz default now());
create table public.translation_jobs(entity_type text,entity_id uuid,field text,target_lang text,source_hash text,status text default 'pending',priority int,updated_at timestamptz default now());
create unique index pending_job on public.translation_jobs(entity_type,entity_id,field,target_lang) where status='pending';
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.unified_tag_assignments(id uuid,entity_type text,entity_id uuid,evidence jsonb);
create table public.tag_suggestions(id uuid,entity_type text,entity_id uuid,status text);
create table public.event_quality_issues(id uuid primary key,event_id uuid references public.events(id),issue_code text,status text,resolved_at timestamptz,reviewed_by uuid,resolution text);
create table public.event_quality_current(event_id uuid primary key,details jsonb);
create table public.review_queue(id uuid,entity_type text,entity_id uuid,status text);
create table public.content_import_findings(entity_table text,entity_id uuid,issue text);
create table public.guide_picks(entity_type text,entity_id uuid);
create table public.cms_quality(source_table text,source_id uuid,source jsonb,version uuid default gen_random_uuid(),
state text default 'pending',decision text,decided_by uuid,decided_at timestamptz,checked_at timestamptz,output jsonb,protected_revision text,
requested bool default false,publication_requested bool default false,attempts int default 0,due_at timestamptz default now(),updated_at timestamptz default now(),primary key(source_table,source_id));
create table api_private.event_description_jobs(event_id uuid primary key,state text default 'pending',stage text default 'pending',attempts int default 0,issues text[] default '{}',priority int,available_at timestamptz default now(),updated_at timestamptz default now(),source_repair_evidence jsonb,source_repair_attempted_at timestamptz);
create function tag_refresh_fixture() returns trigger language plpgsql as $$begin
 new.enrichment_status:=jsonb_set(new.enrichment_status,'{tagging_v1,processed_at}',to_jsonb(now()));return new;end$$;
create trigger zz_tag_refresh before update of description on events for each row execute function tag_refresh_fixture();
create function api_private.quality_snapshot(r jsonb) returns jsonb language sql immutable as $$select jsonb_build_object('title',r->'title','description',r->'description','website',r->'website')$$;
create function quality_refresh_fixture() returns trigger language plpgsql as $$begin
 insert into public.cms_quality(source_table,source_id,source) values('events',new.id,api_private.quality_snapshot(to_jsonb(new)))
 on conflict(source_table,source_id) do update set source=excluded.source,version=excluded.version,due_at=now(),updated_at=now(),attempts=0,decision=null,decided_at=null,decided_by=null;
 return new;end$$;
create trigger quality_refresh after update of description on events for each row execute function quality_refresh_fixture();
${enqueue};
create trigger job_refresh after update of description on events for each row execute function api_private.enqueue_event_description();
create function public.translation_is_source_field(t text,f text) returns bool language sql immutable as $$select true$$;
create function public.translation_locales() returns text[] language sql immutable as $$select array['de','fr']$$;
create function public.translation_hash(t text) returns text language sql immutable as $$select md5(t)$$;
${prov};
${orig};
revoke all on function api_private.invalidate_changed_event_location_review() from public;
create trigger invalidate_changed_event_location_review after update on events for each row execute function api_private.invalidate_changed_event_location_review();
`);
const mapHash=(await db.query<{old:string;new:string}>('select md5($1::jsonb::text) old,md5($2::jsonb::text) new',[oldMap,newMap])).rows[0];
const txv=` ('${id(2)}'::uuid,'${h(dirty)}','${h(plain)}','${version}'::timestamptz,'${mapHash.old}','${mapHash.new}')`;
await db.exec(translation.replace(/(select 1 from \(values\n)[\s\S]*?(\n {9}\) s\(id,)/,(_m,a,b)=>a+txv+b));
await db.exec('create trigger trg_zz_translation_source before update of title,description on events for each row when (old.title is distinct from new.title or old.description is distinct from new.description) execute function public.trg_translation_source_changed()');
for(let n=1;n<=4;n++){
 await db.query('insert into public.events(id,description,updated_at,description_i18n) values($1,$2,$3,$4)',[id(n),dirty,version,n===2?oldMap:{}]);
 await db.query('insert into public.event_sources values($1,$2,$3)',[id(100+n),id(n),{fixture:'original'}]);
 await db.query("insert into public.event_quality_issues values($1,$2,'NAMED_VENUE_UNLINKED','accepted',null,null,$3)",[id(200+n),id(n),issue]);
 await db.query("insert into api_private.event_description_jobs(event_id,state,stage,attempts,issues,priority) values($1,'done','editorial',1,array['fixture'],10)",[id(n)]);
}
const oldDef=(await db.query<{h:string;meta:unknown}>("select md5(pg_get_functiondef('api_private.invalidate_changed_event_location_review()'::regprocedure)) h,to_jsonb(p) meta from pg_proc p where oid='api_private.invalidate_changed_event_location_review()'::regprocedure")).rows[0];
assert.equal(oldDef.h,'c5a4c2c2ec02c567f07fc70e6952a428');
const baseRows=(n:number)=>` ('${id(n)}'::uuid,'${h(dirty)}','${h(plain)}','${version}'::timestamptz)`;
const plainRows=[1,3,4].map(baseRows).join(',\n'),translatedRows=txv.slice(0,-1)+',2)';
const substitute=(s:string)=>{let n=0;return s.replace(/(FOR candidate IN SELECT \* FROM \(VALUES\n)[\s\S]*?(\n {2}\) AS snapshot)/g,(_m,a,b)=>a+(n++===0?plainRows:translatedRows)+b)};
const snapshot=()=>db.query<{data:unknown}>("select jsonb_agg(to_jsonb(i) order by i.id) data from public.event_quality_issues i").then(x=>x.rows[0].data);
const before=await snapshot();
await db.exec(substitute(original));
assert.deepEqual(await snapshot(),before);
assert.equal((await db.query<{n:number}>('select count(*)::int n from public.admin_review_repairs')).rows[0].n,0);
const guardRows=(await db.query<{id:string;rowhash:string;sourcehash:string;acceptedhash:string}>(`select e.id::text,md5(to_jsonb(e)::text) rowhash,
 (select md5(jsonb_agg(to_jsonb(s) order by s.id)::text) from public.event_sources s where s.event_id=e.id) sourcehash,
 (select md5(jsonb_agg(to_jsonb(i) order by i.id)::text) from public.event_quality_issues i where i.event_id=e.id and i.status='accepted' and i.issue_code='NAMED_VENUE_UNLINKED') acceptedhash
 from public.events e order by e.id`)).rows;
const guardValues=guardRows.map((x,i)=>` (${q(x.id)}::uuid,${q(h(dirty))},${q(h(plain))},${q(version)}::timestamptz,${q(i===1?mapHash.old:h('{}'))},${q(i===1?mapHash.new:h('{}'))},${q(x.rowhash)},${q(x.sourcehash)},${q(x.acceptedhash)})`).join(',\n');
const candidate=substitute(recovery).replace(/(INSERT INTO pg_temp.qsc_css85_guard VALUES\n)[\s\S]*?(;\n {2}IF \(SELECT count\(\*\) FROM pg_temp.qsc_css85_guard\)) <> 85/,(_m,a,b)=>a+guardValues+b+' <> 4');
// A sanitized CI snapshot may have no matching events, or public events with
// private source receipts omitted. Both remain strict skips, never approvals.
await db.exec('begin; delete from public.event_sources; delete from public.event_quality_issues; delete from api_private.event_description_jobs; delete from public.events;');
await db.exec(candidate);
assert.equal((await db.query<{n:number}>('select count(*)::int n from public.admin_review_repairs')).rows[0].n,0);
await db.exec('rollback');
await db.exec('begin; delete from public.event_sources;');
await db.exec(candidate);
assert.deepEqual(await snapshot(),before);
assert.equal((await db.query<{n:number}>('select count(*)::int n from public.admin_review_repairs')).rows[0].n,0);
await db.exec('rollback');
await db.query('update public.event_sources set payload=$1 where event_id=$2',[{fixture:'changed source'},id(3)]);
await db.query("update public.events set updated_at='2026-12-29T13:07:00Z' where id=$1",[id(4)]);
await db.exec(candidate);
const rows=(await db.query<{id:string;description:string;description_i18n:unknown}>('select id,description,description_i18n from public.events order by id')).rows;
assert.equal(rows[0].description,plain);assert.deepEqual(rows[0].description_i18n,{});
assert.equal(rows[1].description,plain);assert.deepEqual(rows[1].description_i18n,newMap);
assert.equal(rows[2].description,dirty);assert.equal(rows[3].description,dirty);
assert.deepEqual(await snapshot(),before);
assert.equal((await db.query<{n:number}>('select count(*)::int n from public.admin_review_repairs')).rows[0].n,2);
const afterDef=(await db.query<{h:string;meta:unknown}>("select md5(pg_get_functiondef('api_private.invalidate_changed_event_location_review()'::regprocedure)) h,to_jsonb(p) meta from pg_proc p where oid='api_private.invalidate_changed_event_location_review()'::regprocedure")).rows[0];
assert.deepEqual(afterDef,oldDef);
await db.query('update public.events set description=$1 where id=$2',['Genuine new event location evidence',id(1)]);
await db.query('update public.events set address=$1 where id=$2',['Synthetic actual location change',id(2)]);
const after=(await db.query<{event_id:string;status:string}>('select event_id,status from public.event_quality_issues order by event_id')).rows;
assert.deepEqual(after.map(x=>x.status),['resolved','resolved','accepted','accepted']);
console.log('PASS full one-time transaction: original rollback, plain and translated exact repairs preserve accepted default deny, source/version drift held, original native function restored exact, real description/location edit invalidates.');
} finally {await db.close();}
},60000);
