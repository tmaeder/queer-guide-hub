set local lock_timeout='5s';

-- Source entity kinds govern routing. Names such as Pride Bar and Foundation
-- Room never establish an event or organization on their own.
create or replace function api_private.directory_nonvenue_kind(source text, raw jsonb, normalized jsonb)
returns text language plpgsql immutable set search_path='' as $fn$
declare
 n jsonb := coalesce(normalized,'{}');
 r jsonb := coalesce(raw,'{}');
 source_url text := coalesce(nullif(r->>'url',''),nullif(r->>'permalink',''),n#>>'{metadata,url}','');
 description text := coalesce(nullif(r->>'description',''),n->>'description','');
 subject text;
begin
 if n->>'entityType' in ('organization','event') then return n->>'entityType'; end if;
 if source='gayout' and (
  source_url ~* '^https://(www\.)?gayout\.com/[^/]+/[^/]+/[^/]+/organizations/[^/?#]+/?$'
  or coalesce(n->>'sourceId','') ~ '^/[^/]+/[^/]+/[^/]+/organizations/[^/]+$'
 ) or source='queer-connect' and source_url ~* '^https://(www\.)?queer-connect\.com/directory/organizations/[^/?#]+' then
  return 'organization';
 end if;
 if coalesce(n->>'category','') in ('bar','club','event-venue','other')
  and coalesce(n#>>'{location,address}','') ~* '\m(rotating venues|various venues|multiple venues|venues vary)\M' then
  return 'event_series';
 end if;
 if source<>'lavenderatlas' then return null; end if;
 subject := lower((regexp_match(left(description,180),
  '\m(party collective|events? production company|nonprofit|organization|association|collective|bar|pub|nightclub|venue|club|party)\M','i'))[1]);
 if subject in ('event production company','events production company','nonprofit','organization','association','collective') then
  return 'organization';
 end if;
 if r->>'_kind'='event' or nullif(r->>'start_date','') is not null then return 'event'; end if;
 -- A bar hosting parties stays a bar. Only classify a listing whose subject
 -- is an event, with recurrence or an explicitly named host in its source.
 if not coalesce(r->'categories','[]'::jsonb) ?| array['clubs-parties','pride']
  or coalesce(r->'categories','[]'::jsonb) ?| array['bars','hotels-resorts','cafes','saunas'] then return null; end if;
 subject := lower((regexp_match(left(description,240),
  '\m(nonprofit|organization|association|centre|center|party bar|bar|pub|nightclub|club venue|venue|club night|club|restaurant|cafe|café|party series|event series|party collective|party|festival|celebration|parade|street fair|competition|communal dinner)\M','i'))[1]);
 if subject in ('party series','event series','party collective','party','club night','festival','celebration','parade','street fair','competition','communal dinner')
  and (coalesce(r->'categories','[]'::jsonb) ? 'pride' or left(description,240) ~* '\m(series|recurring|annual|monthly|weekly|roving|rotating|collective)\M|\m(party|night)[^.!?]{0,65}\m(held at|at)\M') then
  return 'event_series';
 end if;
 return null;
end $fn$;
revoke all on function api_private.directory_nonvenue_kind(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.directory_nonvenue_kind(text,jsonb,jsonb) to service_role;

create or replace function api_private.guard_nonvenue_entity_staging()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare kind text;
begin
 if new.target_table is distinct from 'venues' then return new; end if;
 kind:=api_private.directory_nonvenue_kind(new.source_name,new.raw_data,new.normalized_data);
 if kind is null then return new; end if;
 -- Historical receipts are audit history, not pending work.
 if new.disposition in ('inserted','updated','committed','archived') then return new; end if;
 new.ai_validation_status:='needs_review';
 new.review_status:='pending_review';
 new.disposition:='rejected';
 new.error_message:='E_NONVENUE_ENTITY: route '||kind||' through its own pipeline';
 return new;
end $fn$;
revoke all on function api_private.guard_nonvenue_entity_staging() from public,anon,authenticated;
drop trigger if exists zzz_nonvenue_entity_staging on public.ingestion_staging;
create trigger zzz_nonvenue_entity_staging before insert or update of
 raw_data,normalized_data,target_table,source_name,disposition,ai_validation_status,review_status
 on public.ingestion_staging for each row execute function api_private.guard_nonvenue_entity_staging();

-- A confirmed nonvenue cannot become a physical host again through another
-- linker. Existing titles, locality labels, organizers and occurrence dates stay.
create or replace function api_private.guard_event_nonvenue_link()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.venue_id is not null and exists(select 1 from public.venues v
  where v.id=new.venue_id and v.enrichment_status#>>'{nonvenue_candidate,status}'='confirmed') then
  new.venue_id:=null;
 end if;
 return new;
end $fn$;
revoke all on function api_private.guard_event_nonvenue_link() from public,anon,authenticated;
drop trigger if exists a00_event_nonvenue_link on public.events;
create trigger a00_event_nonvenue_link before insert or update
 on public.events for each row execute function api_private.guard_event_nonvenue_link();
drop trigger if exists zzzzzzzzzz_event_nonvenue_link on public.events;
create trigger zzzzzzzzzz_event_nonvenue_link before insert or update
 on public.events for each row execute function api_private.guard_event_nonvenue_link();
