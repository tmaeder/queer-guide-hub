-- Europlus fetish calendar: let review automation verify titled rows.
--
-- Owner decision 2026-12-18. 855 titled events and 160 organisations from the
-- Europlus spreadsheet sat in Review as source_not_authorized: the automation
-- was not allowed to look at the source, and for staging rows it could only
-- ever reject (approval existed for news passing the publication gate only).
-- review_job_reason_needs_input() treats source_not_authorized as terminal,
-- so the jobs were never claimed again.
--
-- 1. jev_staging_source_allowed(): europlus-fetish-calendar for events and
--    organisations. City-only captures stay blocked (retired by their own job).
-- 2. jev_context(): a second candidate, approve_publisher_verified, offered
--    for these rows only. Its explanation is the whole rule: a fetched venue
--    or organiser page must show this exact event title, date (year included)
--    and city, or for an organisation its current activity under this name.
--    The spreadsheet itself is not evidence. Past events usually fail that
--    test; the automation then blocks and default deny rejects them.
-- 3. jev_apply(): staging approval accepts that candidate for these rows. It
--    sets review_status='approved'; trg_staging_human_approval_clears_validation
--    promotes ai_validation_status and the native dedup/review-gate/commit
--    pipeline publishes, with its duplicate guards.
--    It also harvests staging normalized_data.urls as evidence URLs, upgraded
--    to https (Europlus stores links there; before this the automation had
--    none to fetch).
-- 4. Re-queue the blocked jobs so the automation picks them up.
set lock_timeout='5s';

create or replace function api_private.jev_staging_source_allowed(p_source text, p_entity text)
returns boolean language sql immutable set search_path='' as $function$
 select coalesce(case p_entity
 when 'news_article' then p_source='rss-news'
 when 'event' then p_source=any(array[
  'festival-programme','eventfrog','gay-ch','gaybasel','gayout','gaytravel4u','haz-ch','lgbtnetwork',
  'milchjugend','queer-kalender','rheinfetisch','qcal','gaycities','queerde','europlus-fetish-calendar'])
 when 'organization' then p_source='europlus-fetish-calendar'
 when 'venue' then p_source=any(array['gaybasel','eventfrog','milchjugend','haz-ch'])
 when 'marketplace' then p_source=any(array[
  'adamssceptre','autostraddle','backroomgear','beefcakeswimwear','bigbudpress',
  'charliebymz','effenberger','fetchshop','gfwclothing','mr-riegillio','ohmyfantasy',
  'orttu','peaudeloup','pridesocks','prowlerred','puppyplayexpert','regulation',
  'rubbertwunk','rufskin','ryvkstudio','spectrumoutfitters','twink-x','wetforher',
  'abuniverse','friend-of-dorothy'])
 else false end,false);
$function$;

do $patch$
declare v_def text; v_from text; v_to text;
 v_count integer;
begin
 -- jev_context: keep city-only captures blocked, add the publisher-verified candidate.
 v_def := pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure);
 v_from := $a$if not api_private.jev_staging_source_allowed(s->>'source_name',s->>'entity_type') then$a$;
 v_to := $a$if not api_private.jev_staging_source_allowed(s->>'source_name',s->>'entity_type')
  or coalesce(api_private.europlus_city_placeholder((select x from public.ingestion_staging x where x.id=(c.item->>'id')::uuid)),false) then$a$;
 v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
 if v_count <> 1 then raise exception 'jev_context source gate found % times', v_count; end if;
 v_def := replace(v_def, v_from, v_to);
 v_from := $b$'Approve the existing completed passing publication gate; retain the native commit pipeline and duplicate guards.'));end if;$b$;
 v_to := v_from || $b$
 if q='staging' and s->>'source_name'='europlus-fetish-calendar' and s->>'entity_type' in ('event','organization') then
  candidates:=candidates||jsonb_build_array(jsonb_build_object('id','approve_publisher_verified','action','approve',
   'payload',jsonb_build_object('publication_policy','europlus_publisher_verified:v1'),
   'explanation',case when s->>'entity_type'='event'
    then 'Publish this event only if a fetched page from the venue or organiser (not the Europlus spreadsheet) shows this exact event title on this exact date, year included, in this city.'
    else 'Publish this organisation only if a fetched page it operates (website or official social profile, not the Europlus spreadsheet) shows it currently active under this name in this country.' end));
 end if;$b$;
 v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
 if v_count <> 1 then raise exception 'jev_context news approve anchor found % times', v_count; end if;
 v_def := replace(v_def, v_from, v_to);
 -- Staging rows keep their links in normalized_data.urls; the harvest only read
 -- keys named url/source_url, and jev_source_urls() drops plain http. Every
 -- titled Europlus event links http://www.lab-oratory.de/, so the automation
 -- had nothing to fetch. Read the raw array and ask for https.
 v_from := $d$union all select jsonb_path_query(s->'source_content','strict $.**.source_url')$d$;
 v_to := v_from || $d$
 union all select to_jsonb(regexp_replace(link,'^http://','https://')) from public.ingestion_staging st
  cross join jsonb_array_elements_text(case when jsonb_typeof(st.normalized_data->'urls')='array' then st.normalized_data->'urls' else '[]'::jsonb end) link
  where q='staging' and st.id=(c.item->>'id')::uuid and length(link)<=2048$d$;
 v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
 if v_count <> 1 then raise exception 'jev_context url harvest anchor found % times', v_count; end if;
 v_def := replace(v_def, v_from, v_to);
 execute v_def;

 -- jev_apply: accept that candidate for these rows only.
 v_def := pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure);
 v_from := $c$if a='approve' and api_private.review_news_machine_outcome((select enriched_data from public.ingestion_staging where id=i)) is distinct from 'publish' then raise exception 'publication_gate_not_passed';end if;$c$;
 v_to := $c$if a='approve' and api_private.review_news_machine_outcome((select enriched_data from public.ingestion_staging where id=i)) is distinct from 'publish'
  and not (k#>>'{payload,publication_policy}'='europlus_publisher_verified:v1' and exists(select 1 from public.ingestion_staging x
   where x.id=i and x.source_name='europlus-fetish-calendar' and x.entity_type in ('event','organization')
    and not coalesce(api_private.europlus_city_placeholder(x),false))) then raise exception 'publication_gate_not_passed';end if;$c$;
 v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
 if v_count <> 1 then raise exception 'jev_apply staging gate found % times', v_count; end if;
 execute replace(v_def, v_from, v_to);
end $patch$;

-- Re-queue: source_not_authorized is terminal in review_job_reason_needs_input().
update public.admin_review_automation_jobs j
set status='queued', attempts=0, next_attempt_at=now(), outcome='{}'::jsonb,
    lease_token=null, lease_expires_at=null, updated_at=now()
from public.admin_review_cases c join public.ingestion_staging s on s.id=(c.item->>'id')::uuid
where j.case_id=c.id and c.active and c.item->>'queue_type'='staging'
 and s.source_name='europlus-fetish-calendar' and s.entity_type in ('event','organization')
 and not coalesce(api_private.europlus_city_placeholder(s),false)
 and j.status='blocked' and j.outcome->>'reason'='source_not_authorized';

do $verify$
begin
 if not api_private.jev_staging_source_allowed('europlus-fetish-calendar','event')
  or not api_private.jev_staging_source_allowed('europlus-fetish-calendar','organization')
  or api_private.jev_staging_source_allowed('europlus-fetish-calendar','venue')
 then raise exception 'P1 failed: source allowlist'; end if;
 if position('approve_publisher_verified' in regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
  or position('europlus_city_placeholder' in regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
 then raise exception 'P2 failed: jev_context not patched'; end if;
 if position('europlus_publisher_verified:v1' in regexp_replace(pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
 then raise exception 'P3 failed: jev_apply not patched'; end if;
 if exists(select 1 from public.admin_review_automation_jobs j join public.admin_review_cases c on c.id=j.case_id
   join public.ingestion_staging s on s.id=(c.item->>'id')::uuid
  where c.active and s.source_name='europlus-fetish-calendar' and not coalesce(api_private.europlus_city_placeholder(s),false)
   and j.status='blocked' and j.outcome->>'reason'='source_not_authorized')
 then raise exception 'P4 failed: titled Europlus jobs still blocked as source_not_authorized'; end if;
end $verify$;
reset lock_timeout;
