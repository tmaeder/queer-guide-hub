-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215172246 with no repo file — the signature of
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
-- Candidate discovery is evidence gathering; Jev still verifies the exact venue.
set local lock_timeout='5s';
create function api_private.jev_venue_automation_allowed(p_event uuid)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists(select 1 from public.events e where e.id=p_event and e.duplicate_of_id is null
  and e.venue_id is null and e.is_public and e.review_status in('approved','auto')
  and coalesce(e.status,'active') not in('archived','cancelled')
  and not(coalesce(e.field_provenance->'venue_id','{}') ?|
   array['manual_hold','manual_review_required','requires_confirm','force_review','governance_resolution','hard_blocker'])
  and coalesce(e.field_provenance#>>'{venue_id,human_reviewed}','false')<>'true'
  and coalesce(e.field_provenance#>>'{venue_id,source}','') not in('human','manual','admin','user')
  and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
   and h.actor_kind='human' and h.changed_fields&&array['venue_id'])
  and not exists(select 1 from public.review_queue q where q.entity_id=e.id and q.entity_type='event'
   and q.review_type='venue_link_candidate' and q.status='pending' and (q.resolved_by is not null or q.resolved_at is not null
    or coalesce(q.details,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  and not exists(select 1 from public.event_quality_issues i where i.event_id=e.id and i.issue_code='NAMED_VENUE_UNLINKED'
   and (i.reviewed_by is not null or i.status='open' and (i.reviewed_at is not null or i.resolved_at is not null or i.resolution is not null
    or coalesce(i.evidence,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))));
$fn$;
revoke all on function api_private.jev_venue_automation_allowed(uuid) from public,anon,authenticated;
grant execute on function api_private.jev_venue_automation_allowed(uuid) to service_role;

create function api_private.jev_venue_candidate_ids(p_event uuid)
returns table(id uuid) language sql stable security definer set search_path='' as $fn$
 with event as materialized(select e.* from public.events e where e.id=p_event
  and api_private.jev_venue_automation_allowed(e.id)),
 aliases as materialized(select a.duplicate_of_id,public.dedup_despace(a.name) name_key
  from public.venues a join event e on a.city_id=e.city_id and a.country_id=e.country_id
  where a.duplicate_of_id is not null)
 select v.id from event e join public.venues v on v.city_id=e.city_id and v.country_id=e.country_id
 where v.duplicate_of_id is null and v.closed_at is null and v.review_status='approved' and v.seo_indexable
  and coalesce(v.closure_status,'open')='open' and not coalesce(v.safety_gated,false)
  and (exists(select 1 from aliases a where a.duplicate_of_id=v.id and a.name_key=public.dedup_despace(e.venue_name))
   or (lower(btrim(e.website)) ~ '^https?://[a-z0-9][a-z0-9.-]*[.][a-z]{2,}([/?#][^[:space:]]*)?$'
    and lower(btrim(v.website)) ~ '^https?://[a-z0-9][a-z0-9.-]*[.][a-z]{2,}([/?#][^[:space:]]*)?$'
    and regexp_replace(public.extract_website_domain(lower(btrim(e.website))),'^www[.]','')=
        regexp_replace(public.extract_website_domain(lower(btrim(v.website))),'^www[.]','')))
 order by v.id limit 5;
$fn$;
revoke all on function api_private.jev_venue_candidate_ids(uuid) from public,anon,authenticated;
grant execute on function api_private.jev_venue_candidate_ids(uuid) to service_role;

do $venue_context$
declare d text;anchor text:=$a$or v.id::text in(select x->>'id'from$a$;
 gate text:=$a$if c.family='venue' and e->>'venue_id' is null then$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
  or (length(d)-length(replace(d,gate,'')))/length(gate)<>1
 then raise exception 'Venue context candidate contract changed';end if;
 d:=replace(d,anchor,$a$or v.id in(select candidate.id from api_private.jev_venue_candidate_ids((e->>'id')::uuid) candidate)
  $a$||anchor);
 execute replace(d,gate,gate||$a$
 if not api_private.jev_venue_automation_allowed((e->>'id')::uuid) then
 return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,'related','{}'::jsonb,
  'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,
  'input_hash',md5(c.fingerprint||coalesce(s::text,'')||coalesce(e::text,'')),'blocker','protected_review');
 end if;$a$);
end $venue_context$;

do $venue_apply$
declare d text;anchor text:=$a$if c.family='venue' and k#>>'{payload,venue_id}' is not null then$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then raise exception 'Venue application contract changed';end if;
 execute replace(d,anchor,anchor||$a$
 perform 1 from public.events ev where ev.id=e for update;
 perform 1 from public.venues target where target.id=(k#>>'{payload,venue_id}')::uuid for update;
 perform 1 from public.review_queue held where held.entity_type='event' and held.entity_id=e
  and held.review_type='venue_link_candidate' order by held.id for update;
 perform 1 from public.event_quality_issues held where held.event_id=e and held.issue_code='NAMED_VENUE_UNLINKED'
  order by held.id for update;
 if not api_private.jev_venue_automation_allowed(e) then raise exception 'protected_venue_link';end if;$a$);
end $venue_apply$;
;
