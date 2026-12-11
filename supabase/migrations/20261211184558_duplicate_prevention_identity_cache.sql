-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261211184558 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
create function api_private.provider_identity_key(source text) returns text language sql immutable set search_path='' as $$
 select case when k ~ '^google(_places|_maps|maps)?$' then 'google' when k ~ '^open_?street_?map$|^osm$' then 'osm' else k end
 from (select regexp_replace(lower(btrim(coalesce(source,''))),'[^a-z0-9]+','_','g') k) normalized
$$;
revoke all on function api_private.provider_identity_key(text) from public,anon,authenticated;

-- Private cache shared by nightly matching and every writer. No public entity data API.
create table api_private.content_identity_cache (
 entity_type text not null check(entity_type in ('event','venue')),
 entity_id uuid not null, city_id uuid, country_id uuid, name_key text not null,
 core_tokens text[] not null, street_key text, house_number text,
 source_slug text, source_entity_id text, start_date timestamptz, venue_id uuid,
 document jsonb not null, primary key(entity_type,entity_id)
);
alter table api_private.content_identity_cache enable row level security;
revoke all on api_private.content_identity_cache from public,anon,authenticated;
create index content_identity_name on api_private.content_identity_cache(entity_type,city_id,name_key,start_date);
create index content_identity_source on api_private.content_identity_cache(entity_type,source_slug,source_entity_id) where source_entity_id is not null;
create index content_identity_tokens on api_private.content_identity_cache using gin(core_tokens);
create index content_identity_place on api_private.content_identity_cache(entity_type,city_id,street_key,house_number);

create function api_private.cache_content_identity(kind text, d jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare doc jsonb; nm text; is_live boolean;
begin
 if kind not in ('event','venue') then raise exception 'Unsupported identity type'; end if;
 is_live:=d->>'duplicate_of_id' is null and coalesce(d->>'status','')<>'archived'
   and coalesce(d->>'review_status','')<>'archived' and (kind='event' or d->>'closed_at' is null);
 if not is_live then
  delete from api_private.content_identity_cache where entity_type=kind and entity_id=(d->>'id')::uuid; return;
 end if;
 nm:=coalesce(d->>'name',d->>'title','');
 select jsonb_object_agg(key,value) into doc from jsonb_each(d) where key=any(array[
  'id','name','title','city','city_id','country','country_id','address','website','website_domain','phone','phone_e164',
  'email','platform_ids','start_date','end_date','venue_id','venue_name','edition','parent_event_id','event_type','festival_id',
  'date_status','data_source','external_id','quality_score','is_featured','created_at']);
 doc:=doc||jsonb_build_object('substance',((nullif(btrim(d->>'address'),'') is not null)::int
  +(nullif(d->>'website','') is not null)::int+(length(coalesce(d->>'description',''))>60)::int
  +(nullif(d->>'phone','') is not null)::int));
 insert into api_private.content_identity_cache(entity_type,entity_id,city_id,country_id,name_key,core_tokens,
  street_key,house_number,source_slug,source_entity_id,start_date,venue_id,document)
 values(kind,(d->>'id')::uuid,(d->>'city_id')::uuid,(d->>'country_id')::uuid,public.dedup_despace(nm),
  public.dedup_core_tokens(nm,d->>'city'),public.dedup_street_key(d->>'address'),public.dedup_house_number(d->>'address'),
  nullif(api_private.provider_identity_key(d->>'data_source'),''),nullif(btrim(d->>'external_id'),''),(d->>'start_date')::timestamptz,
  (d->>'venue_id')::uuid,doc)
 on conflict(entity_type,entity_id) do update set city_id=excluded.city_id,country_id=excluded.country_id,
 name_key=excluded.name_key,core_tokens=excluded.core_tokens,street_key=excluded.street_key,house_number=excluded.house_number,
 source_slug=excluded.source_slug,source_entity_id=excluded.source_entity_id,start_date=excluded.start_date,
 venue_id=excluded.venue_id,document=excluded.document;
end $$;
revoke all on function api_private.cache_content_identity(text,jsonb) from public,anon,authenticated;

create function api_private.sync_content_identity() returns trigger
language plpgsql security definer set search_path='' as $$
declare kind text:=case TG_TABLE_NAME when 'events' then 'event' else 'venue' end;
begin
 if TG_OP='DELETE' then
  delete from api_private.content_identity_cache where entity_type=kind and entity_id=OLD.id; return OLD;
 end if;
 perform api_private.cache_content_identity(kind,to_jsonb(NEW)); return NEW;
end $$;
revoke all on function api_private.sync_content_identity() from public,anon,authenticated;
create trigger content_identity_cache_sync after insert or update of name,city,city_id,country,country_id,address,phone,phone_e164,email,website,website_domain,platform_ids,data_source,external_id,duplicate_of_id,closed_at,review_status,description,quality_score,is_featured or delete on public.venues
 for each row execute function api_private.sync_content_identity();
create trigger content_identity_cache_sync after insert or update of title,city,city_id,country,country_id,address,start_date,end_date,venue_id,venue_name,edition,parent_event_id,event_type,festival_id,date_status,data_source,external_id,duplicate_of_id,status,review_status,quality_score,is_featured or delete on public.events
 for each row execute function api_private.sync_content_identity();

create function api_private.backfill_content_identity(kind text,batch_size integer default 1000) returns integer
language plpgsql set search_path='' as $$
declare r record; n integer:=0; tab text;
begin
 tab:=case kind when 'event' then 'events' when 'venue' then 'venues' end;
 if tab is null then raise exception 'Unsupported identity type'; end if;
 for r in execute format('select to_jsonb(t) d from public.%I t where t.duplicate_of_id is null
  and not exists(select 1 from api_private.content_identity_cache c where c.entity_type=$1 and c.entity_id=t.id)
  and coalesce(t.review_status,'''')<>''archived'' and %s
  order by t.id limit $2',tab,case kind when 'event' then 'coalesce(t.status,'''')<>''archived''' else 't.closed_at is null' end) using kind,least(greatest(batch_size,1),10000)
 loop perform api_private.cache_content_identity(kind,r.d); n:=n+1; end loop;
 return n;
end $$;
revoke all on function api_private.backfill_content_identity(text,integer) from public,anon,authenticated;


create index content_identity_occurrence on api_private.content_identity_cache(entity_type,city_id,start_date);
create table api_private.dedup_cleanup_state (
 entity_type text primary key, cursor_id uuid, last_success_at timestamptz,
 cycle_started_at timestamptz, cycle_completed_at timestamptz, last_result jsonb,
 records_scanned bigint not null default 0, consecutive_failures integer not null default 0
);
alter table api_private.dedup_cleanup_state enable row level security;
revoke all on api_private.dedup_cleanup_state from public,anon,authenticated;
create or replace function api_private.event_identity_pairs()
returns table(a_id uuid,b_id uuid,a_title text,b_title text,is_auto boolean,conf numeric,reason text,dm double precision,
 aq numeric,af boolean,ac timestamptz,bq numeric,bf boolean,bc timestamptz)
language sql stable set search_path='' as $$
 with anchors as materialized (
  select * from api_private.content_identity_cache where entity_type='event'
   and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null
     or entity_id=any(current_setting('app.dedup_anchor_ids',true)::uuid[]))
  order by entity_id limit 1000
 ), pairs as materialized (
  select a.entity_id aid,b.entity_id bid,a.document ad,b.document bd
  from anchors a join api_private.content_identity_cache b on b.entity_type='event' and a.city_id=b.city_id
   and a.entity_id<>b.entity_id and a.start_date=b.start_date
  union
  select a.entity_id,b.entity_id,a.document,b.document
  from anchors a join api_private.content_identity_cache b on b.entity_type='event' and a.city_id=b.city_id
   and a.entity_id<>b.entity_id and b.start_date between a.start_date-interval '31 days' and (a.document->>'end_date')::timestamptz
   and (a.document->>'end_date')::timestamptz-a.start_date between interval '20 hours' and interval '31 days'
   and (b.document->>'end_date')::timestamptz-b.start_date between interval '20 hours' and interval '31 days'
   and (b.document->>'end_date')::timestamptz>=a.start_date and a.core_tokens && b.core_tokens
 ), decided as materialized (
  select *,api_private.event_identity_reason(ad,bd) why from pairs
 ) select aid,bid,ad->>'title',bd->>'title',why in ('festival_identity_range','event_identity_instant','event_verified_alias'),
 case when why in ('festival_identity_range','event_identity_instant','event_verified_alias') then 0.96 else 0.84 end::numeric,
 why,null::double precision,
 case when ad->>'parent_event_id' is not null then 1000000000 else 0 end+coalesce((ad->>'quality_score')::numeric,0)+least(31,greatest(0,extract(epoch from (ad->>'end_date')::timestamptz-(ad->>'start_date')::timestamptz)/86400))*1000,
 (ad->>'is_featured')::boolean,(ad->>'created_at')::timestamptz,
 case when bd->>'parent_event_id' is not null then 1000000000 else 0 end+coalesce((bd->>'quality_score')::numeric,0)+least(31,greatest(0,extract(epoch from (bd->>'end_date')::timestamptz-(bd->>'start_date')::timestamptz)/86400))*1000,
 (bd->>'is_featured')::boolean,(bd->>'created_at')::timestamptz
 from decided where why is not null limit 1200
$$;
CREATE OR REPLACE FUNCTION api_private.run_dedup_truth_sweep(p_type text, p_mode text DEFAULT 'queue_only'::text, p_merge_cap integer DEFAULT 300)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  r record;
  v_sql text;
  v_keep uuid; v_drop uuid; v_keep_t text; v_drop_t text;
  v_result jsonb; v_audit uuid; v_ins int;
  v_cluster jsonb;
  v_merged int := 0; v_queued int := 0; v_skipped int := 0; v_capped int := 0;
  v_would_merge int := 0; v_would_queue int := 0;
  v_first_error text := null; v_chained int := 0;
  v_queue_cap constant int := 200;
begin
  perform public.assert_admin_or_internal();
  if p_mode not in ('dry_run','queue_only','full') then
    raise exception 'unknown mode %', p_mode;
  end if;

  -- Common candidate shape: a_id, b_id, a_title, b_title, is_auto, conf,
  -- reason, dm (distance), aq/af/ac + bq/bf/bc (canonical ranking inputs).
  v_sql := case p_type
  -- See the migration header for how every rung below was derived and which of
  -- the 106 hand-read pairs it accounts for. Three rules are load-bearing and
  -- easy to undo by accident:
  --   * distance is DISPLAY ONLY. It gates nothing and vetoes nothing.
  --   * rung 3 (>= 2 core tokens) sits above every corroborator rung, so all of
  --     them are implicitly >= 2-token. Moving it down re-opens Jessheim Pride.
  --   * rung 5 (cross-city) sits above domain / phone / shell, so a pair that
  --     crosses a city boundary can only auto-merge on an ADDRESS or a place id.
  --     Moving it down lets a chain auto-merge on its shared domain.
  when 'venue' then $q$
    with live as (
      select v.id, v.name, v.latitude lat, v.longitude lng, v.city, v.city_id, v.country_id,
             ik.name_key dsp,
             ik.core_tokens core,
             v.website_domain dom,
             nullif(btrim(v.phone_e164),'') ph,
             nullif(v.platform_ids->>'google','') gid,
             ik.house_number hn,
             ik.street_key st,
             -- "substance": how much of a record this row actually is. A shell is
             -- a row with none of it. Counted, not scored, so the rung is a plain
             -- least(a,b) = 0 rather than a threshold anyone can drift.
             ((coalesce(nullif(btrim(v.address),''),'') <> '')::int
            + (v.website is not null and v.website <> '')::int
            + (coalesce(length(v.description),0) > 60)::int
            + (v.phone is not null and v.phone <> '')::int) subst,
             v.quality_score::numeric q, v.is_featured::boolean f, v.created_at::timestamptz c
      from public.venues v join api_private.content_identity_cache ik on ik.entity_type='venue' and ik.entity_id=v.id
      where v.duplicate_of_id is null and v.closed_at is null
        and v.review_status is distinct from 'archived'
        and v.data_source is distinct from 'refuge-restrooms'
        and v.name_normalized is not null and length(v.name_normalized) >= 3),
    keys as (
      select a.id a_id, b.id b_id, false cross_city, false weak_name
      from live a join live b on a.city_id = b.city_id and a.id <> b.id and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null or a.id=any(current_setting('app.dedup_anchor_ids',true)::uuid[])) and a.dsp = b.dsp
      where length(a.dsp) >= 4
      union all
      select a.id, b.id, false, cardinality(a.core) < 2
      from live a join live b on a.city_id = b.city_id and a.id <> b.id and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null or a.id=any(current_setting('app.dedup_anchor_ids',true)::uuid[]))
        and a.core = b.core and a.dsp <> b.dsp
      where cardinality(a.core) >= 1
      union all
      select a.id, b.id, true, false
      from live a join live b on a.country_id = b.country_id and a.id <> b.id and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null or a.id=any(current_setting('app.dedup_anchor_ids',true)::uuid[]))
        and a.dsp = b.dsp and not coalesce(a.city_id = b.city_id, false)
      where length(a.dsp) >= 4 and a.country_id is not null),
    pairs as (
      select k.a_id, k.b_id, a.name a_title, b.name b_title,
             coalesce(k.cross_city, false) cross_city,
             coalesce(k.weak_name, false) weak_name,
             coalesce(a.gid is not null and a.gid = b.gid, false) gid_agree,
             -- The leading number is often a postcode, not a house number. That is
             -- safe ONLY because containment is also required: two venues sharing a
             -- postcode have street keys that neither contains the other.
             coalesce(a.hn is not null and b.hn is not null and a.hn = b.hn
                      and length(a.st) >= 6 and length(b.st) >= 6
                      and (position(a.st in b.st) > 0 or position(b.st in a.st) > 0), false) addr_agree,
             coalesce(a.dom is not null and a.dom = b.dom, false) dom_agree,
             coalesce(a.ph is not null and a.ph = b.ph, false) ph_agree,
             coalesce(least(a.subst, b.subst) = 0, false) shell,
             coalesce(a.hn is not null and b.hn is not null and a.hn <> b.hn, false) addr_conflict,
             coalesce(a.dom is not null and b.dom is not null and a.dom <> b.dom, false) dom_conflict,
             coalesce(a.ph is not null and b.ph is not null and a.ph <> b.ph, false) ph_conflict,
             coalesce(a.gid is not null and b.gid is not null and a.gid <> b.gid, false) gid_conflict,
             public.haversine_m(a.lat,a.lng,b.lat,b.lng) dm,
             a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
      from keys k join live a on a.id = k.a_id join live b on b.id = k.b_id),
    armed as (
      select a_id, b_id, a_title, b_title, dm, aq, af, ac, bq, bf, bc,
             case when gid_agree                            then 'google_place_id'
                  when addr_conflict or dom_conflict
                    or ph_conflict or gid_conflict           then 'identity_conflict'
                  when weak_name                             then 'single_token_core'
                  when addr_agree                            then 'same_street_address'
                  when cross_city                            then 'cross_city_name_only'
                  when dom_agree                             then 'same_domain'
                  when ph_agree                              then 'same_phone'
                  when shell                                 then 'shell_absorbed'
                  else 'name_key_uncorroborated' end arm
      from pairs)
    select a_id, b_id, a_title, b_title,
           arm in ('google_place_id','same_street_address','same_domain',
                   'same_phone','shell_absorbed') is_auto,
           case arm when 'google_place_id'     then 0.99
                    when 'same_street_address' then 0.97
                    when 'same_domain'         then 0.95
                    when 'same_phone'          then 0.94
                    when 'shell_absorbed'      then 0.93
                    when 'name_key_uncorroborated' then 0.80
                    else 0.70 end::numeric conf,
           arm reason, dm, aq, af, ac, bq, bf, bc
    from armed
    order by is_auto desc, conf desc limit 1200 $q$
  -- Blocking key: same calendar day, and either an identical despaced title or one
  -- title containing the other (>= 8 chars a side). Containment restores the rule
  -- 20260510110000 added and 20260522000000 reverted while calling itself a no-op --
  -- but only as a CANDIDATE generator, and only when the pair also agrees on the
  -- exact instant and city, because hand-reading the cohort shows its failure mode is
  -- sub-events, not duplicates ("Muscle Classic V Pre-Party" vs "Muscle Classic V",
  -- "Video Lounge at the Original GLBT Expo" vs "The Original GLBT Expo"). Those are
  -- programme relationships -- exactly what _event_merge_core's umbrella guard
  -- refuses -- so containment never reaches is_auto.
  --
  -- That is why `not same_title` is the FIRST rung of the ladder rather than a late
  -- one. Widening the blocking key silently widened the two pre-existing venue arms,
  -- which were written for an exact-title key and merge at 0.97/0.96: measured, 10
  -- containment pairs reached them. All 10 happen to be true duplicates ("Explicit"
  -- vs "EXPLICIT - Nov 13th" at Kauz), but arm_venue_id accepts a +/-48h spread at one
  -- venue, so "Muscle Classic V Pre-Party" and "Muscle Classic V" at the same venue
  -- two hours apart would have auto-merged a sub-event into its parent. Putting the
  -- containment rung first makes every later rung implicitly same_title, so the
  -- invariant this comment states is the one the code enforces.
  --
  -- The new auto arm is exact_instant_same_city, and it comes from the reviewers.
  -- All 50 event pairs a human has ever rejected carry the same note, "separate
  -- showtimes of one production", and EVERY one of them has a different start_date.
  -- Meanwhile 66 pairs sat open with an identical start_date. Two events at the same
  -- instant in the same city under the same title are not two showings of anything.
  --
  -- Two vetoes, both found by reading rows rather than by reasoning:
  --   * DIFFERENT CITY IS ABSOLUTE. "Dining out for Life" runs the same day in
  --     Asheville, Seattle and Minneapolis; "Transgender Day of Remembrance" in
  --     Charlotte and New York. `is not distinct from` is NOT the test -- two NULL
  --     city_ids satisfy it, and 2 live pairs are exactly that. A null city is not
  --     evidence of a shared city.
  --   * MIDNIGHT IS A PLACEHOLDER, NOT A MEASUREMENT. Two rows both stamped 00:00
  --     agree only on the date, which is already the blocking key, so they add no
  --     evidence and drop to review.
  -- A venue-name disagreement also drops to review: same title, same instant, same
  -- city but two different named venues is ambiguous, not identical.
  --
  -- ONE LADDER. `arm` is chosen once, and is_auto/conf/reason are all read off it.
  -- Writing the reason and the confidence as two parallel CASE expressions is what
  -- let them disagree in an earlier draft of this branch -- measured, it produced
  -- 'exact_instant_midnight' at both 0.85 and 0.80, the 0.80 rows being pairs that
  -- did not share an instant at all. A single ladder makes that unspellable.
  --
  -- Every arm predicate is coalesced to false. `a.vn = b.vn` is NULL when one side
  -- has no venue name, which made arm_venue_name -- and therefore is_auto -- NULL on
  -- live rows. NULL was treated as not-auto downstream, so this preserves behaviour
  -- while removing a null that would otherwise reach the reviewer as
  -- `auto_eligible: null`.
  when 'event' then $q$ select * from api_private.event_identity_pairs() $q$
  when 'marketplace' then $q$
    with live as (
      select id, title, merchant_domain,
             public.dedup_despace(title) dsp, public.dedup_core_tokens(title, null) core,
             quality_score::numeric q, featured::boolean f, created_at::timestamptz c
      from public.marketplace_listings
      where duplicate_of_id is null and status = 'active' and merchant_domain is not null
        and title_normalized is not null and length(title_normalized) >= 3)
    select * from (
      select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
             true is_auto, 0.97::numeric conf, 'same_merchant_key' reason,
             null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
      from live a join live b on a.merchant_domain = b.merchant_domain
        and a.id < b.id and a.dsp = b.dsp
      where length(a.dsp) >= 4
    ) u order by is_auto desc limit 800 $q$
  when 'city' then $q$
    with live as (
      select c.id, c.name, c.country_id, c.region_name,
             c.latitude lat, c.longitude lng, c.wikidata_qid qid,
             public.dedup_despace(c.name) dsp,
             public.dedup_despace(regexp_replace(c.name, '\s*,\s*[^,]+$', '')) base,
             btrim(substring(c.name from ',\s*([^,]+)$')) tail,
             co.name cname, co.code ccode,
             c.completeness_score::numeric q, c.is_capital::boolean f,
             c.created_at::timestamptz c_at
      from public.cities c
      left join public.countries co on co.id = c.country_id
      where c.duplicate_of_id is null and c.shell_status is distinct from 'merged')
    select * from (
      -- qid_exact: one Wikidata item is one place. A real gazetteer identifier,
      -- so it holds across spellings, scripts and exonyms.
      select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
             true is_auto, 0.99::numeric conf, 'qid_exact' reason,
             public.haversine_m(a.lat,a.lng,b.lat,b.lng) dm,
             a.q aq, a.f af, a.c_at ac, b.q bq, b.f bf, b.c_at bc
      from live a join live b on a.id < b.id
      where a.qid is not null and a.qid = b.qid
      union all
      -- name_exact: identical name key in one country. A disagreeing Wikidata id
      -- or region vetoes it -- two real cities of one name in one country.
      select a.id, b.id, a.name, b.name,
             coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 10000, false),
             case when coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 10000, false)
                  then 0.97 else 0.85::numeric end,
             case when coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 10000, false)
                  then 'name_exact_geo' else 'name_exact_no_geo' end,
             public.haversine_m(a.lat,a.lng,b.lat,b.lng),
             a.q, a.f, a.c_at, b.q, b.f, b.c_at
      from live a join live b on a.country_id = b.country_id and a.id < b.id and a.dsp = b.dsp
      where length(a.dsp) >= 4
        and not (a.qid is not null and b.qid is not null and a.qid <> b.qid)
        and not coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) > 50000, false)
        and not (a.region_name is not null and b.region_name is not null
                 and public.dedup_despace(a.region_name) <> public.dedup_despace(b.region_name))
      union all
      -- name_qualifier: "X, <own country or region>" is the name X with a
      -- qualifier. The base row must carry a gazetteer id, so the claim never
      -- rests on the name alone.
      -- Orientation is PINNED, not scored. The caller's canonical pick is
      -- quality->featured->oldest, and for this arm that is the wrong question:
      -- which row survives is decided by which one carries the qualifier, never
      -- by which one happens to score higher. Today all 25 pairs would orient
      -- correctly under scoring anyway -- a shell with a higher completeness
      -- score would silently rename Berlin to "Berlin, Germany", so the constants
      -- below remove that possibility instead of relying on it not happening.
      select a.id, b.id, a.name, b.name,
             true, 0.95::numeric, 'name_qualifier',
             public.haversine_m(a.lat,a.lng,b.lat,b.lng),
             1::numeric, true, a.c_at, 0::numeric, false, b.c_at
      from live a join live b
        on a.country_id = b.country_id and a.id <> b.id
       and b.base = a.dsp and b.base <> b.dsp
      where length(a.dsp) >= 3
        and a.qid is not null and b.qid is null
        and public.dedup_despace(b.tail) in (
              public.dedup_despace(a.cname), lower(a.ccode), public.dedup_despace(a.region_name))
        and coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 25000, true)
    ) u order by is_auto desc, conf desc limit 800 $q$
  when 'personality' then $q$
    with live as (
      select id, name, wikidata_qid, birth_date, public.dedup_despace(name) dsp,
             quality_score::numeric q, is_featured::boolean f, created_at::timestamptz c
      from public.personalities
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           ((a.wikidata_qid is not null and a.wikidata_qid = b.wikidata_qid)
            or (a.birth_date is not null and a.birth_date = b.birth_date)) is_auto,
           case when (a.wikidata_qid is not null and a.wikidata_qid = b.wikidata_qid)
                  or (a.birth_date is not null and a.birth_date = b.birth_date)
                then 0.97 else 0.75::numeric end conf,
           case when (a.wikidata_qid is not null and a.wikidata_qid = b.wikidata_qid)
                  or (a.birth_date is not null and a.birth_date = b.birth_date)
                then 'despace_corroborated' else 'despace_namesake' end reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'hotel' then $q$
    with live as (
      select id, name, city_id, latitude::numeric lat, longitude::numeric lng,
             public.dedup_despace(name) dsp,
             null::numeric q, featured::boolean f, created_at::timestamptz c
      from public.hotels
      where duplicate_of_id is null and city_id is not null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           (a.lat is not null and b.lat is not null
            and public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 150) is_auto,
           case when a.lat is not null and b.lat is not null
                 and public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 150
                then 0.96 else 0.80::numeric end conf,
           case when a.lat is not null and b.lat is not null
                 and public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 150
                then 'despace_geo' else 'despace_no_geo' end reason,
           public.haversine_m(a.lat,a.lng,b.lat,b.lng) dm,
           a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.city_id = b.city_id and a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'queer_village' then $q$
    with live as (
      select id, name, city_id, public.dedup_despace(name) dsp,
             completeness_score::numeric q, featured::boolean f, created_at::timestamptz c
      from public.queer_villages
      where duplicate_of_id is null and city_id is not null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           true is_auto, 0.96::numeric conf, 'despace_same_city' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.city_id = b.city_id and a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    limit 800 $q$
  when 'organization' then $q$
    with live as (
      select id, name, city_id, website_domain, public.dedup_despace(name) dsp,
             completeness_score::numeric q, false::boolean f, created_at::timestamptz c
      from public.organizations
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           (a.website_domain is not null and a.website_domain = b.website_domain) is_auto,
           case when a.website_domain is not null and a.website_domain = b.website_domain
                then 0.96 else 0.80::numeric end conf,
           case when a.website_domain is not null and a.website_domain = b.website_domain
                then 'despace_domain' else 'despace_same_city' end reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
      and ((a.website_domain is not null and a.website_domain = b.website_domain)
           or (a.city_id is not null and a.city_id = b.city_id))
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'group' then $q$
    with live as (
      select id, name, nullif(lower(btrim(coalesce(city,''))),'') cty,
             public.dedup_despace(name) dsp,
             member_count::numeric q, featured::boolean f, created_at::timestamptz c
      from public.community_groups
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           (a.cty is not null and a.cty = b.cty) is_auto,
           case when a.cty is not null and a.cty = b.cty then 0.95 else 0.70::numeric end conf,
           case when a.cty is not null and a.cty = b.cty
                then 'despace_same_city' else 'despace_only' end reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'milestone' then $q$
    with live as (
      select id, title, extract(year from date) yr, public.dedup_despace(title) dsp,
             (status = 'published')::int::numeric q, false::boolean f, created_at::timestamptz c
      from public.milestones
      where duplicate_of_id is null and date is not null)
    select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
           true is_auto, 0.95::numeric conf, 'title_year' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.yr = b.yr and a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 6
    limit 800 $q$
  -- news: same feed, same day, same despaced title AND a byte-identical body.
  -- A shared headline alone is multi-outlet coverage -- a news_stories concern
  -- that must never merge -- so the identity has to come from the article
  -- itself. is_auto is unconditionally true here: the join IS the auto gate,
  -- and a news pair that does not clear it is dropped rather than queued (see
  -- the guards in the loop below).
  --
  -- Only two arms, both measured on the live corpus:
  --   content        17 pairs. Byte-identical bodies behind the same headline
  --                  on the same day from the same feed. Spot-checked: they are
  --                  Google-News re-ingests of one article under different
  --                  opaque token URLs ("Senegal's Prime Minister Pushes for
  --                  Anti-LGBT Law" x4, "Turkey puts 11 on trial" x4).
  --   canonical_url   0 pairs today, but it is a URL identity and cannot be
  --                  wrong -- only 4 canonical_urls in the whole table are
  --                  shared at all, max 2 rows each.
  --
  -- image_hash and excerpt were tried and REJECTED as arms. They are not
  -- identities, they are reuse: 5,120 rows share an image_hash with some other
  -- row, one image is reused across 104 articles, and 83 hashes recur 10+
  -- times (outlets reuse a section/stock image). Between them those two arms
  -- contributed 19 of the 36 pairs the wider gate produced, including its only
  -- live candidate -- "Summer Travel and LGBTQ Music", which matched on image
  -- alone while its body and excerpt both differed, i.e. not a duplicate.
  --
  -- No 90-day window. Every one of the 17 real duplicates was published
  -- Feb-Apr 2026; a 90-day cutoff (which the other types use to bound a fuzzy
  -- join) would have made a rule that is exact hide every case it exists for.
  -- length(content) >= 32 keeps a trivially short shared stub from ever
  -- standing in as an identity.
  when 'news' then $q$
    with live as (
      select id, title, canonical_url, content,
             source_id, published_at::date pday, public.dedup_despace(title) dsp,
             quality_score::numeric q, is_featured::boolean f, created_at::timestamptz c
      from public.news_articles
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
           true is_auto, 0.99::numeric conf, 'same_source_identical_body' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b
      on a.source_id = b.source_id and a.pday = b.pday and a.id < b.id and a.dsp = b.dsp
     and ( (a.content is not null and length(a.content) >= 32 and a.content = b.content)
        or (a.canonical_url is not null and a.canonical_url <> '' and a.canonical_url = b.canonical_url) )
    where length(a.dsp) >= 6
    limit 800 $q$
  when 'country' then $q$
    with live as (
      select id, name, code, public.dedup_despace(name) dsp,
             content_completeness_score::numeric q, false::boolean f, created_at::timestamptz c
      from public.countries
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           true is_auto, 0.95::numeric conf, 'name_exact_iso' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
      and not (a.code is not null and b.code is not null and upper(a.code) <> upper(b.code))
    limit 800 $q$
  else null end;

  if v_sql is null then raise exception 'unsupported type %', p_type; end if;

  for r in execute v_sql loop
    -- rejection memory: an admin already said "not a duplicate"
    if exists (
      select 1 from public.dedup_review_queue
      where entity_type = p_type and status = 'rejected'
        and least(keep_id, drop_id) = least(r.a_id, r.b_id)
        and greatest(keep_id, drop_id) = greatest(r.a_id, r.b_id)
    ) then v_skipped := v_skipped + 1; continue; end if;

    -- News is fully automatic: auto-merge or drop, never a human. Dormant with
    -- the current gate (is_auto is always true) but it keeps the promise if the
    -- gate ever grows a non-auto arm again.
    if p_type = 'news' and not r.is_auto then
      v_skipped := v_skipped + 1; continue;
    end if;

    -- canonical pick: quality desc -> featured -> oldest
    if (coalesce(r.aq,-1) >  coalesce(r.bq,-1))
       or (coalesce(r.aq,-1) = coalesce(r.bq,-1) and coalesce(r.af,false) and not coalesce(r.bf,false))
       or (coalesce(r.aq,-1) = coalesce(r.bq,-1) and coalesce(r.af,false) = coalesce(r.bf,false) and r.ac <= r.bc)
    then v_keep := r.a_id; v_drop := r.b_id; v_keep_t := r.a_title; v_drop_t := r.b_title;
    else v_keep := r.b_id; v_drop := r.a_id; v_keep_t := r.b_title; v_drop_t := r.a_title; end if;

    if p_mode = 'dry_run' then
      if r.is_auto then v_would_merge := v_would_merge + 1;
      else v_would_queue := v_would_queue + 1; end if;
      continue;
    end if;

    if r.is_auto and p_mode = 'full' then
      if v_merged >= p_merge_cap then v_capped := v_capped + 1; continue; end if;
      begin
        if p_type = 'venue' then v_result := public.merge_venues(v_keep, v_drop);
        elsif p_type = 'city' then v_result := public.merge_cities(v_keep, v_drop);
        else v_result := public.merge_entities(p_type => p_type, p_keep_id => v_keep, p_drop_id => v_drop);
        end if;
        v_audit := (v_result->>'audit_id')::uuid;
        v_merged := v_merged + 1;
        update public.dedup_review_queue
           set status = 'superseded', reviewed_at = now()
         where status = 'open' and entity_type = p_type
           and (keep_id = v_drop or drop_id = v_drop);
        perform public._dedup_write_corroboration_signal(p_type, v_keep, v_drop, v_audit, r.reason);
      exception when others then
        -- The counter alone made a THROWING merge indistinguishable from a
        -- skipped candidate: both land in v_skipped and the summary reports a
        -- number with no cause. Keep the count, surface the first reason.
        --
        -- But NOT every throw here is a fault. When one venue exists in three
        -- copies -- "Boys Sauna" in Gijon and "Boys-Sauna" twice in Oviedo, all
        -- at C/. Luis Braille 1 -- the run generates all three pairs, and the
        -- first merge repoints the third row via the dup_children update inside
        -- _venue_merge_core. The remaining pair then hits that function's own
        -- guards ('drop venue already merged' / 'keep venue is itself a
        -- duplicate') and raises. That is the chain collapsing CORRECTLY, and
        -- reporting it as a merge failure would cry wolf on the most ordinary
        -- multi-copy case there is.
        --
        -- Classified by STATE, not by matching the message text: the guard
        -- wording lives in another function and a reworded raise would silently
        -- turn every chain collision back into a false alarm.
        --
        -- Scoped to venue rather than made generic. Every merge core raises on an
        -- already-merged row, so the other 11 types have the same latent case, but
        -- a generic check means a dynamic lookup across 12 tables inside an
        -- exception handler. Venue is what this migration measured and what the
        -- capped first pass in 20330101100400 asserts on; the rest keep their
        -- existing behaviour (counted as a skip, reported as merge_error) rather
        -- than getting an untested change smuggled in here.
        v_skipped := v_skipped + 1;
        if p_type = 'venue' and exists (
             select 1 from public.venues
              where id in (v_keep, v_drop) and duplicate_of_id is not null) then
          v_chained := v_chained + 1;
        elsif p_type = 'event' and exists (select 1 from public.events where id in (v_keep,v_drop) and duplicate_of_id is not null) then
          v_chained := v_chained + 1;
        elsif v_first_error is null then
          v_first_error := left(sqlerrm, 300);
        end if;
      end;
    else
      -- The load-bearing half of the promise. This branch is reached by an
      -- auto-eligible pair whenever mode <> 'full', so gating on is_auto above
      -- is not enough -- a flip of admin_automations.conditions.mode back to
      -- queue_only would otherwise put news in front of a human again.
      if p_type = 'news' then v_skipped := v_skipped + 1; continue; end if;
      if v_queued >= v_queue_cap then v_capped := v_capped + 1; continue; end if;
      -- Events carry the fields the decision actually turns on. Every one of the 50
      -- event pairs rejected to date hinged on the start time, and the old payload
      -- (two titles, a null distance and a match_type) did not carry it -- so the
      -- reviewer had to leave the inbox to tell a duplicate from a second showtime.
      if p_type = 'event' then
        v_cluster := jsonb_build_object(
          'keep', public._dedup_event_cluster_side(v_keep),
          'drop', public._dedup_event_cluster_side(v_drop),
          'distance_m', r.dm, 'match_type', r.reason, 'auto_eligible', r.is_auto);
      -- Venues have the same problem events had: all 4 pairs a human ever rejected
      -- turned on the street address, and the generic payload below does not carry
      -- it. See 20330101100050.
      elsif p_type = 'venue' then
        v_cluster := jsonb_build_object(
          'keep', public._dedup_venue_cluster_side(v_keep),
          'drop', public._dedup_venue_cluster_side(v_drop),
          'distance_m', r.dm, 'match_type', r.reason, 'auto_eligible', r.is_auto);
      else
        v_cluster := jsonb_build_object(
          'keep', jsonb_build_object('id', v_keep, 'title', v_keep_t),
          'drop', jsonb_build_object('id', v_drop, 'title', v_drop_t),
          'distance_m', r.dm, 'match_type', r.reason, 'auto_eligible', r.is_auto);
      end if;
      insert into public.dedup_review_queue
        (entity_type, keep_id, drop_id, cluster, confidence, reason, source)
      values (p_type, v_keep, v_drop, v_cluster, r.conf, r.reason, 'sweep')
      on conflict do nothing;
      get diagnostics v_ins = row_count;
      if v_ins > 0 then
        v_queued := v_queued + 1;
        perform public._dedup_set_needs_attention(p_type, v_keep, true);
        perform public._dedup_set_needs_attention(p_type, v_drop, true);
      end if;
    end if;
  end loop;

  if p_mode = 'full' and v_merged > 0 then
    perform public.collapse_entity_dup_chains(p_type);
  end if;

  return jsonb_build_object('type', p_type, 'mode', p_mode,
    'auto_merged', v_merged, 'queued', v_queued, 'skipped', v_skipped, 'capped', v_capped,
    'would_merge', v_would_merge, 'would_queue', v_would_queue,
    'chain_skipped', v_chained, 'merge_error', v_first_error,
    'scope',case when p_type='event' or nullif(current_setting('app.dedup_anchor_ids',true),'') is not null then 'bounded_batch' else 'full' end);
end; $function$
;
