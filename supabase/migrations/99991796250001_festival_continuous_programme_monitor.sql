-- Keep requested festival sources alive between editions. Closure requires recorded evidence.
create table public.festival_programme_monitors (
 festival_id uuid primary key references public.festivals(id) on delete cascade,
 source_urls text[] not null, retired_at timestamptz, closure_evidence text,
 last_checked_at timestamptz, last_result jsonb not null default '{}',
 check (retired_at is null or length(closure_evidence)>20)
);
alter table public.festival_programme_monitors enable row level security;
revoke all on public.festival_programme_monitors from public,anon,authenticated;
grant all on public.festival_programme_monitors to service_role;
insert into public.festival_programme_monitors(festival_id,source_urls)
select seed.festival_id, seed.source_urls
from (values ('c7043336-b62f-5232-9ef2-04a6ca2f505e'::uuid,ARRAY['https://queerscope.de/festival/1-queerlustinale/']::text[]),('0c4eb8c8-ddf2-5702-90ce-9d5fbe5999a6'::uuid,ARRAY['https://www.queer-weiterstadt.de','https://queer-weiterstadt.de/wp/programm/']::text[]),('202ea1bc-f60e-55a3-8678-c0c179cd1fb5'::uuid,ARRAY['https://www.queerfilmfest-kassel.de/']::text[]),('f8051e24-2683-5d5a-831b-07e604d9bc5a'::uuid,ARRAY['https://www.175-geschichte.de/index.php/77-filmerbefestival-potsdam']::text[]),('790fadbd-e44f-5990-825f-b36f0baeb4f8'::uuid,ARRAY['https://www.xposedfilmfestival.com/','https://www.xposedfilmfestival.com/2026/program']::text[]),('f91cfb7d-795c-53e6-88d9-ac665cf747c0'::uuid,ARRAY['https://www.queersicht.ch/']::text[]),('2309e3b8-c500-5f6b-ad39-2cf878fe2eca'::uuid,ARRAY['https://www.queerfilm.de/']::text[]),('0ce4ca35-437b-5f5a-8912-759d969ed5b4'::uuid,ARRAY['https://www.koki-es.de/','https://www.koki-es.de/programm/gesamtprogramm']::text[]),('6f792aa8-77dc-5323-ab72-191f9f54ed20'::uuid,ARRAY['https://www.freiburger-lesbenfilmtage.de/','https://freiburger-lesbenfilmtage.de/programm/']::text[]),('21c090ce-50f9-5bff-b633-e5d40cc6b2d9'::uuid,ARRAY['https://schwule-filmwoche.de/','https://schwule-filmwoche.de/programmhefte/']::text[]),('903f1b71-f887-5144-8736-666aa0e40adf'::uuid,ARRAY['https://www.hiqff.de/','https://www.hiqff.de/festival/2026/timetable-2026?locale=en']::text[]),('25cfbc1e-5514-5081-8aca-6ba056dff687'::uuid,ARRAY['https://www.perlenfilmfestival.de/','https://www.perlenfilmfestival.de/archiv']::text[]),('53c90569-7a0f-5536-8920-3faf1a81402d'::uuid,ARRAY['https://www.ok-wernigerode.de','https://www.ok-wernigerode.de/html/program.html']::text[]),('dd96988a-f486-550b-be1f-747c2299f9b8'::uuid,ARRAY['https://pridepictures.de','https://pridepictures.de/programm']::text[]),('7b02a581-c586-5662-b678-d475318663c8'::uuid,ARRAY['https://queergestreift.com/','https://queergestreift.com/timetable/']::text[]),('c023a59e-a10b-5c53-8f46-fcb443dbd10e'::uuid,ARRAY['https://www.pinkpanorama.ch/','https://www.pinkpanorama.ch/festivalprogramm/']::text[]),('367ed4a2-6f13-57ba-abe8-77addbb36525'::uuid,ARRAY['https://www.qffm.de/','https://qffm.de/programm/']::text[]),('21cbb554-6d6d-514c-9a6f-0c4918df3a72'::uuid,ARRAY['https://www.queerstreifen.de/','https://queerstreifen.de/filmprogramm-2026/','https://queerstreifen.de/beiprogramm-2026/']::text[]),('654ae8d3-4a1e-544e-b52d-87408f9a45ba'::uuid,ARRAY['https://www.camillo-goerlitz.de/queercinemaweek2025']::text[]),('b4e99b4d-fd66-5f46-9539-7d0d55003161'::uuid,ARRAY['https://www.qffol.de/','https://www.qffol.de/programm-2026/']::text[]),('8df0fb26-d69d-5778-9287-cc7189bb2e66'::uuid,ARRAY['https://queer-streifen.de/de/','https://queer-streifen.de/de/das-festival-2026/langfilme/']::text[]),('1a5cc029-bf27-5de3-a4bf-59bad4080d79'::uuid,ARRAY['https://queerfilmfest-rostock.de/']::text[]),('5712563a-87d3-5300-a990-8073a297ed9a'::uuid,ARRAY['https://sourafilmfest.com','https://sourafilmfest.com/program-2026/']::text[]),('774783ab-c7f4-58c4-9ab7-f0982f0dffe4'::uuid,ARRAY['https://frauenfilmfest.com/','https://frauenfilmfest.com/archiv/festarchiv/']::text[]),('0e453b1b-286d-58f6-b4af-df7d6750eaba'::uuid,ARRAY['https://queerscope.de/en/']::text[]),('61f8b3eb-397b-4929-b5c4-4ec833d61b19'::uuid,ARRAY['https://pinkapple.ch/']::text[]),('6e8c8957-abca-5c5e-9a32-dcfc071e0043'::uuid,ARRAY['https://pinkapple.ch/']::text[]),('d188a456-2a4e-5ad1-9b88-f3a04272cbe2'::uuid,ARRAY['https://cakebythelake.ch/']::text[]),('fae16de0-4993-5075-b5a0-d53a5a4184f3'::uuid,ARRAY['https://www.everybodysperfect.ch/']::text[]),('eb5555d4-b05a-550d-9774-d34d6ad389cb'::uuid,ARRAY['https://www.naked-men.ch/festival-zurich/de/']::text[]),('19a91507-ca1c-51fc-bc55-3a5d93f1d51d'::uuid,ARRAY['https://kulturzueri.ch/db/veranstaltungen/41451-7383-queer_bay_day/']::text[]),('1048d350-a7ec-5884-821b-ddd2fa662879'::uuid,ARRAY['https://www.grossehalle.ch/programm/uqff']::text[]),('82f19151-1df6-5a95-9e59-d2a03b49c4c0'::uuid,ARRAY['https://coastisqueer.com/']::text[]),('efc84017-f416-4239-a22c-0cb7e569250c'::uuid,ARRAY['https://www.ellafestival.com/','https://www.ellafestival.com/ellamallorca2027','https://www.ellafestival.com/ellamallorca2027-1']::text[]),('8dbbf840-9738-5791-bbed-9f98d0cbdf28'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('3713d91c-330b-5500-8bb3-bdc7f7dfccf8'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('e3f76869-12cf-5a60-99f3-b69b3a1ef709'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('92f349f4-985d-5877-bef9-0d3b1df5ea4c'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('961fec37-fcf3-5bdb-8937-268b606d1ee7'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('4756da50-043e-51f5-aae4-3940fdc5b3d9'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('fa21408d-657d-502e-b4b7-88fc9940b7f7'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('edb850d9-704d-5a71-bb18-8fd01623301a'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('2ef6b6b6-5b6d-5601-b425-f67a2e99ced3'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('9ca83c41-48e9-55f0-a72d-66810897c714'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('69ada6f8-891d-518d-9ebe-75f9e9ff5c9e'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('2a394c07-16a3-5533-850a-2a711d739a80'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('0029fca8-65fe-5e17-9260-3f887781a70d'::uuid,ARRAY['https://queerfilmfestival.net/']::text[]),('81c467b6-4616-5786-ad6a-0f2ff86d6e4e'::uuid,ARRAY['https://www.ellafestival.com/agendaellacolombia2027']::text[]),('f626cfca-8a61-59c4-9c8a-405e30d5ab54'::uuid,ARRAY['https://frauenfilmfest.com/']::text[]),('f9cea0da-07f8-5760-b6e4-c0377285cf89'::uuid,ARRAY['https://www.queerfilm.de/']::text[])) as seed(festival_id,source_urls)
join public.festivals f on f.id=seed.festival_id
on conflict(festival_id) do update set source_urls=excluded.source_urls;
create or replace function public.claim_festival_programme_scans(
  p_limit integer default 2, p_festival_id uuid default null, p_dry_run boolean default false
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_result jsonb; v_ids uuid[]; v_token uuid := gen_random_uuid();
begin
  if not p_dry_run then
    insert into public.festival_programme_scans(festival_id,edition_id)
    select f.id,e.id from public.festivals f
    join lateral (
      select id from public.events
      where festival_id=f.id and duplicate_of_id is null and parent_event_id is null
        and status is distinct from 'cancelled'
        and (coalesce(end_date,start_date)>=now() and start_date<now()+interval '365 days'
          or exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null))
        and coalesce(end_date,start_date)-start_date<=interval '62 days'
      order by (coalesce(end_date,start_date)>=now()) desc,
        case when coalesce(end_date,start_date)>=now() then extract(epoch from start_date) else -extract(epoch from start_date) end limit 1
    ) e on true
    where f.listed and f.merged_into_id is null
      and not exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is not null)
      and not public.location_is_high_risk(f.country_id,f.city_id)
      and (p_festival_id is null or f.id=p_festival_id)
    on conflict(festival_id) do update set
      edition_id=excluded.edition_id,pending_urls='{}',visited_urls='{}',next_scan_at=now()
    where festival_programme_scans.edition_id<>excluded.edition_id;
  end if;

  if not p_dry_run then
    select array_agg(festival_id) into v_ids from (
      select s.festival_id from public.festival_programme_scans s
      join public.festivals f on f.id=s.festival_id
      join public.events e on e.id=s.edition_id
      where (p_festival_id is null or s.festival_id=p_festival_id)
        and (p_festival_id is not null or s.next_scan_at<=now())
        and (s.lease_until is null or s.lease_until<now())
        and f.listed and f.merged_into_id is null
        and not exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is not null) and e.duplicate_of_id is null
        and e.status is distinct from 'cancelled' and (coalesce(e.end_date,e.start_date)>=now()
          or exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null))
        and not public.location_is_high_risk(f.country_id,f.city_id)
        and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) ~ '^https?://'
        and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) !~* '^https?://(www\.)?(gayout\.com|qcal\.app|patroc\.com|gaycities\.com|queer-kalender\.nl)(/|$)'
      order by s.next_scan_at,e.start_date
      limit greatest(1,least(coalesce(p_limit,2),2))
      for update of s skip locked
    ) picked;
    update public.festival_programme_scans set lease_until=now()+interval '3 minutes',lease_token=v_token
      where festival_id=any(v_ids);
  end if;

  select coalesce(jsonb_agg(to_jsonb(work)), '[]') into v_result from (
    select f.id as festival_id,e.id as edition_id,f.name,e.title as edition_title,
      coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) as website,s.programme_url,
      e.start_date,coalesce(e.end_date,e.start_date) as end_date,
      f.city,f.country,e.timezone,
      case when cardinality(s.pending_urls)>0 then s.pending_urls
        else array[coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website)] end as pending_urls,
      coalesce(s.visited_urls,'{}') as visited_urls,v_token as lease_token,
      coalesce((select source_urls from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),'{}') as monitor_urls
    from public.festivals f
    join lateral (
      select * from public.events
      where festival_id=f.id and duplicate_of_id is null and parent_event_id is null
        and status is distinct from 'cancelled'
        and (coalesce(end_date,start_date)>=now() and start_date<now()+interval '365 days'
          or exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null))
        and coalesce(end_date,start_date)-start_date<=interval '62 days'
      order by (coalesce(end_date,start_date)>=now()) desc,
        case when coalesce(end_date,start_date)>=now() then extract(epoch from start_date) else -extract(epoch from start_date) end limit 1
    ) e on true
    left join public.festival_programme_scans s on s.festival_id=f.id
    where f.listed and f.merged_into_id is null
      and not exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is not null)
      and not public.location_is_high_risk(f.country_id,f.city_id)
      and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) ~ '^https?://'
        and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) !~* '^https?://(www\.)?(gayout\.com|qcal\.app|patroc\.com|gaycities\.com|queer-kalender\.nl)(/|$)'
      and (p_festival_id is null or f.id=p_festival_id)
      and (p_dry_run or f.id=any(v_ids))
    order by coalesce(s.next_scan_at,'1970-01-01'),e.start_date
    limit greatest(1,least(coalesce(p_limit,2),2))
  ) work;
  return v_result;
end $$;

update public.admin_automations set description='Native recurring festival checks: keep registered official sites under monitoring between editions. Crawl programmes, screening details, calendars and PDF booklets; retain failures and incomplete coverage for review. Only explicit documented permanent closure retires a requested source.',updated_at=now() where slug='festival_programme_scan';

insert into public.festival_programme_monitors(festival_id,source_urls)
select seed.festival_id::uuid, seed.source_urls
from (values
('18187ce9-c449-46fb-a44d-eb50ebaf2bee',array['https://queer-festival.de/']),
('2f6fff5e-d765-4e97-b888-ba72d457de30',array['https://lilaqueerfestival.ch/','https://lilaqueerfestival.ch/programm'])) as seed(festival_id,source_urls)
join public.festivals f on f.id=seed.festival_id::uuid
on conflict(festival_id) do update set source_urls=excluded.source_urls;
create table public.festival_programme_directory (
 url text primary key,member_urls text[] not null default '{}',last_checked_at timestamptz,last_result jsonb not null default '{}'
);
alter table public.festival_programme_directory enable row level security;
revoke all on public.festival_programme_directory from public,anon,authenticated;
grant all on public.festival_programme_directory to service_role;
insert into public.festival_programme_directory(url) values ('https://queerscope.de/en/');

CREATE OR REPLACE FUNCTION public.commit_event_staging_item(p_staging_id uuid, p_actor text DEFAULT 'pipeline-commit'::text)
 RETURNS TABLE(event_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_gap_before jsonb; v_gap_after jsonb; v_gap_donor jsonb;
  v_stage       RECORD;
  v_norm        JSONB;
  v_enr         JSONB;
  v_loc         JSONB;
  v_meta        JSONB;
  v_source_slug TEXT;
  v_source_eid  TEXT;
  v_title       TEXT;
  v_description TEXT;
  v_event_type  TEXT;
  v_start       TIMESTAMPTZ;
  v_end         TIMESTAMPTZ;
  v_venue_id    UUID;
  v_venue_name  TEXT;
  v_city        TEXT;
  v_country     TEXT;
  v_address     TEXT;
  v_state       TEXT;
  v_postal      TEXT;
  v_city_id     UUID;
  v_geo_reason  TEXT;
  v_country_id  UUID;
  v_lat         NUMERIC;
  v_lng         NUMERIC;
  v_website     TEXT;
  v_ticket_url  TEXT;
  v_edition     TEXT;
  v_timezone    TEXT;
  v_images      TEXT[];
  v_existing_id UUID;
  v_payload     JSONB;
  v_hash        TEXT;
  v_lock_key    BIGINT;
  v_action      TEXT;
  v_result_id   UUID;
BEGIN
  SELECT * INTO v_stage FROM public.ingestion_staging WHERE id = p_staging_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'staging_item_not_found: %', p_staging_id; END IF;
  IF v_stage.target_table <> 'events' THEN RAISE EXCEPTION 'not_an_event_staging_item: target=%', v_stage.target_table; END IF;
  IF v_stage.disposition IN ('inserted','updated','committed','rejected') THEN
    event_id := v_stage.target_record_id; action := 'noop'; RETURN NEXT; RETURN;
  END IF;

  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);
  v_enr  := coalesce(v_stage.enriched_data,   '{}'::jsonb);
  v_loc  := coalesce(v_norm->'location', '{}'::jsonb);
  v_meta := coalesce(v_norm->'metadata', v_stage.raw_data, '{}'::jsonb);

  v_title       := nullif(btrim(coalesce(v_norm->>'title', v_norm->>'name')), '');
  v_description := nullif(btrim(coalesce(v_norm->>'description', v_enr->>'description')), '');
  v_event_type  := coalesce(nullif(v_norm->>'event_type',''), 'other');
  v_start       := nullif(coalesce(v_norm->>'start_date', v_norm->'dates'->>'start'),'')::timestamptz;
  v_end         := nullif(coalesce(v_norm->>'end_date', v_norm->'dates'->>'end'),'')::timestamptz;
  v_venue_id    := nullif(v_norm->>'venue_id','')::uuid;
  v_venue_name  := nullif(btrim(coalesce(v_norm->>'venue_name', v_meta->>'venue_name')), '');
  v_city        := nullif(btrim(coalesce(v_loc->>'city', v_norm->>'city')), '');
  v_country     := nullif(btrim(coalesce(nullif(btrim(v_loc->>'country_code'),''), nullif(btrim(v_loc->>'countryCode'),''), nullif(btrim(v_loc->>'country'),''), nullif(btrim(v_norm->>'country'),''))), '');
  v_address     := nullif(btrim(coalesce(v_loc->>'address', v_norm->>'address')), '');
  v_state       := nullif(btrim(coalesce(v_loc->>'state', v_loc->>'region', v_norm->>'state',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,state,name}' END,
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,state,stateCode}' END)), '');
  v_postal      := nullif(btrim(coalesce(v_loc->>'postal_code', v_loc->>'postcode', v_norm->>'postal_code',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,postalCode}' END)), '');
  v_lat         := nullif(coalesce(v_loc->>'lat', v_norm->>'latitude'),'')::numeric;
  v_lng         := nullif(coalesce(v_loc->>'lng', v_norm->>'longitude'),'')::numeric;
  v_website     := nullif(btrim(v_norm->>'website'), '');
  v_ticket_url  := nullif(btrim(coalesce(v_norm->>'ticket_url', v_norm->'urls'->>0)), '');
  v_edition     := nullif(btrim(v_norm->>'edition'), '');
  v_timezone    := nullif(btrim(coalesce(v_loc->>'timezone', v_norm->>'timezone',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,timezone}' END)), '');

  IF jsonb_typeof(v_norm->'images') = 'array' THEN
    SELECT array_agg(value::text) INTO v_images FROM jsonb_array_elements_text(v_norm->'images');
  END IF;

  v_source_slug := coalesce(v_stage.source_name, v_stage.source_type, 'unknown');
  v_source_eid  := coalesce(v_stage.source_entity_id, v_meta->>'id', v_meta->>'external_id', v_meta->>'source_id');

  IF v_title IS NULL THEN RAISE EXCEPTION 'event_missing_title: staging=%', p_staging_id; END IF;
  IF v_start IS NULL THEN RAISE EXCEPTION 'event_missing_start_date: staging=%', p_staging_id; END IF;

  v_lock_key := hashtextextended(
    public.normalize_name(v_title) || '|' ||
    coalesce(v_venue_id::text, coalesce(v_city,'')) || '|' ||
    to_char(v_start, 'YYYY-MM-DD HH24'),
    0
  );
  PERFORM pg_advisory_xact_lock(v_lock_key);

  IF v_source_eid IS NOT NULL THEN
    SELECT es.event_id INTO v_existing_id FROM public.event_sources es
    WHERE es.source_slug = v_source_slug AND es.source_entity_id = v_source_eid LIMIT 1;
  END IF;

  IF v_existing_id IS NULL AND v_stage.dedup_match_id IS NOT NULL
     AND coalesce(v_stage.dedup_match_table,'events') = 'events'
     AND v_stage.dedup_status IN ('duplicate','merge_candidate') THEN
    v_existing_id := v_stage.dedup_match_id;
  END IF;

  -- Geo resolution — absent entirely before this migration, which is why 26,840
  -- live events carried a country STRING but a NULL country_id. Mirrors the
  -- venue RPC: country first (independent of city), then city scoped by it.
  -- The venue the event belongs to is the most specific signal, so it wins.
  IF v_venue_id IS NOT NULL THEN
    SELECT v.city_id, v.country_id INTO v_city_id, v_country_id
    FROM public.venues v WHERE v.id = v_venue_id;
  END IF;

  IF v_country_id IS NULL AND v_country IS NOT NULL THEN
    SELECT id INTO v_country_id FROM public.countries
    WHERE duplicate_of_id IS NULL
      AND (upper(code) = upper(v_country) OR lower(name) = lower(v_country)
           OR lower(name) = lower(regexp_replace(regexp_replace(btrim(v_country), '^the\s+', '', 'i'), '\s+of\s+america$', '', 'i')))
    LIMIT 1;
  END IF;
  -- events.country carries ISO2 (events_country_iso2_check): store the code
  -- when resolved; drop unresolvable full text rather than violate the CHECK.
  IF v_country_id IS NOT NULL THEN
    SELECT upper(c2.code) INTO v_country FROM public.countries c2 WHERE c2.id = v_country_id;
  ELSIF v_country IS NOT NULL AND v_country !~ '^[A-Za-z]{2}$' THEN
    v_country := NULL;
  END IF;

  IF v_city_id IS NULL AND v_city IS NOT NULL AND v_country_id IS NOT NULL THEN
    -- Use the canonical locality/municipality, region and coordinate evidence.
    -- Never choose a global population winner or create a city during a commit.
    SELECT r.city_id,r.reason INTO v_city_id,v_geo_reason
    FROM public.city_resolve_or_create(
      p_name=>v_city,p_country_id=>v_country_id,p_region_hint=>v_state,
      p_lat=>v_lat,p_lng=>v_lng,p_allow_create=>false,
      p_source_slug=>v_source_slug,p_actor=>'pipeline-commit',
      p_requester=>'event_staging',p_requester_ref=>p_staging_id,
      p_postal_code=>v_postal
    ) r;
    IF v_city_id IS NULL AND v_geo_reason IS NOT NULL AND v_geo_reason<>'create_not_allowed' THEN
      RAISE EXCEPTION 'event_city_resolution_refused: %',v_geo_reason USING ERRCODE='23514';
    END IF;
  END IF;

  v_payload := jsonb_build_object('raw', v_stage.raw_data, 'normalized', v_norm, 'enriched', v_enr);
  v_hash := encode(extensions.digest(v_payload::text, 'sha256'), 'hex');

  IF v_existing_id IS NULL THEN
    INSERT INTO public.events (
      title, description, event_type, start_date, end_date,
      venue_id, venue_name, address, city, country,
      city_id, country_id, state, postal_code,
      latitude, longitude, website, ticket_url, edition,
      timezone, images,
      data_source, external_id, last_synced_at, last_refreshed_at,
      status, created_at, updated_at
    ) VALUES (
      v_title, v_description, v_event_type, v_start, v_end,
      v_venue_id, v_venue_name, v_address,
      v_city, v_country,
      v_city_id, v_country_id, v_state, v_postal,
      v_lat, v_lng, v_website, v_ticket_url, v_edition,
      v_timezone, v_images,
      v_source_slug, v_source_eid, now(), now(),
      'active', now(), now()
    ) RETURNING id INTO v_result_id;
    v_action := 'inserted';
  ELSE
    SELECT to_jsonb(t) INTO v_gap_before FROM public.events t WHERE id=v_existing_id FOR UPDATE; UPDATE public.events e SET
      description = public.merge_gap_value(e.description, v_description),
      address     = coalesce(nullif(e.address,''), v_address, e.address),
      venue_name  = coalesce(nullif(e.venue_name,''), v_venue_name, e.venue_name),
      end_date    = coalesce(e.end_date, v_end),
      latitude = CASE WHEN e.latitude IS NULL AND e.longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lat ELSE e.latitude END,
      longitude = CASE WHEN e.latitude IS NULL AND e.longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lng ELSE e.longitude END,
      city_id     = coalesce(e.city_id, v_city_id),
      country_id  = coalesce(e.country_id, v_country_id),
      state       = coalesce(e.state, v_state),
      postal_code = public.merge_gap_value(e.postal_code, v_postal),
      website     = public.merge_gap_value(e.website, v_website),
      ticket_url  = public.merge_gap_value(e.ticket_url, v_ticket_url),
      edition     = coalesce(e.edition, v_edition),
      timezone    = public.merge_gap_value(e.timezone, v_timezone),
      images      = CASE WHEN array_length(e.images,1) IS NULL THEN v_images ELSE e.images END,
      last_refreshed_at = now(),
      updated_at  = now()
    WHERE e.id = v_existing_id; SELECT to_jsonb(t) INTO v_gap_after FROM public.events t WHERE id=v_existing_id;
          SELECT public.merge_gap_normalized('event',normalized_data,enriched_data) INTO v_gap_donor FROM public.ingestion_staging WHERE id=p_staging_id;
          PERFORM public.merge_gap_write('events',v_existing_id,public.merge_gap_patch('event',v_gap_after,v_gap_donor));
          SELECT to_jsonb(t) INTO v_gap_after FROM public.events t WHERE id=v_existing_id;
    v_result_id := v_existing_id;
    v_action    := 'updated';
  END IF;

  IF v_source_eid IS NOT NULL THEN
    INSERT INTO public.event_sources AS es (
      event_id, source_slug, source_entity_id, source_url, payload, payload_hash,
      confidence, is_primary, first_seen_at, last_seen_at
    ) VALUES (
      v_result_id, v_source_slug, v_source_eid,
      nullif(btrim(v_meta->>'url'), ''), v_payload, v_hash,
      coalesce(v_stage.ai_confidence_score, 1.0),
      v_action = 'inserted', now(), now()
    )
    ON CONFLICT (source_slug, source_entity_id) DO UPDATE SET
      payload = EXCLUDED.payload, payload_hash = EXCLUDED.payload_hash,
      confidence = EXCLUDED.confidence, last_seen_at = now();
  END IF;

  -- The server-selected edition survives the canonical staging commit.
  IF v_stage.source_name = 'festival-programme'
    AND nullif(v_norm->'metadata'->>'edition_id','') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.events parent
      WHERE parent.id=(v_norm->'metadata'->>'edition_id')::uuid
        AND parent.parent_event_id IS NULL AND parent.festival_id IS NOT NULL
        AND parent.duplicate_of_id IS NULL) THEN
      RAISE EXCEPTION 'Festival programme edition is no longer canonical';
    END IF;
    PERFORM set_config('app.programme_link_source','official-festival-programme-ingestion',true);
    UPDATE public.events SET parent_event_id=(v_norm->'metadata'->>'edition_id')::uuid
      WHERE id=v_result_id AND parent_event_id IS NULL;
  END IF;

  UPDATE public.ingestion_staging SET
    disposition = v_action, target_record_id = v_result_id,
    processed_at = now(), updated_at = now()
  WHERE id = p_staging_id;

  INSERT INTO public.ingestion_events (staging_id, stage, old_status, new_status, actor, payload)
  VALUES (p_staging_id, 'commit', v_stage.disposition, v_action, p_actor,
          jsonb_build_object('field_transfer',public.merge_gap_changes('event',v_gap_before,v_gap_after),'source_slug', v_source_slug, 'source_entity_id', v_source_eid,
                             'action', v_action, 'event_id', v_result_id, 'target_table', 'events'));

  event_id := v_result_id; action := v_action; RETURN NEXT;
END;
$function$
;
