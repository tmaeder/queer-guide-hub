-- Only a verified future event can satisfy recent_events. Historical activity
-- can supply context but cannot establish that a listing has reopened.
do $patch$
declare f regprocedure; src text;
begin
 foreach f in array array['public.directory_review_candidates()'::regprocedure,
  'public.directory_social_batch()'::regprocedure,'api_private.directory_local_sources()'::regprocedure] loop
  src:=pg_get_functiondef(f);
  if position('e.status=''published''' in src)=0 then raise exception 'Unexpected event filter %',f;end if;
  src:=replace(src, $a$e.status='published' and e.last_verified_at$a$, $a$e.status='active' and e.last_verified_at$a$);
  src:=replace(src,$a$e.last_verified_at>now()-interval '30 days' and e.status='published'$a$,
    $a$e.status in ('active','completed')$a$);
  src:=replace(src,$a$e.status='published'$a$, $a$e.status in ('active','completed')$a$);
  execute src;
 end loop;
 foreach f in array array['public.directory_save_social_batch(jsonb)'::regprocedure,
    'public.directory_review_sources(uuid)'::regprocedure] loop
  src:=pg_get_functiondef(f);
  if position($a$'outxout','lavenderatlas'$a$ in src)=0 then raise exception 'Unexpected directory list %',f;end if;
  execute replace(src,$a$'outxout','lavenderatlas'$a$,$a$'outxout','lavenderatlas','agendaq','nude-places'$a$);
 end loop;
 src:=pg_get_functiondef('api_private.directory_press_backfill()'::regprocedure);
 execute replace(src,$a$schedule='12 seconds'$a$,$a$schedule='7 seconds'$a$);
end $patch$;

select cron.schedule('directory-press-recovery','7 seconds','select api_private.directory_press_backfill()');

-- Repair previously missed activity without disturbing leases, retries or articles.
with linked as materialized (
 select e.venue_id, (array_agg(e.id order by e.start_date desc))[1:3] ids
 from public.events e
 where e.start_date between now()-interval '180 days' and now()+interval '90 days'
  and e.venue_id is not null and e.status in ('active','completed') and e.review_status='approved'
  and e.is_public and not e.safety_gated and not e.gated_location_private and e.duplicate_of_id is null
 group by e.venue_id
)
update public.directory_social_checks d set evidence=jsonb_set(
 d.evidence||'{"recent_activity":true}'::jsonb,'{local_sources,events}',to_jsonb(l.ids),true)
from linked l join api_private.directory_social_scope s on s.kind='venue' and s.entity_id=l.venue_id
where d.kind=s.kind and d.entity_id=s.entity_id
 and d.checked_at is not null and (d.evidence->>'checked_url') is not distinct from s.website
 and d.evidence ? 'local_sources';

-- Only add exact public guide references. These identify sources, never activity.
with guides as materialized (
 select v.venue_id,jsonb_agg(distinct v.source_slug) publishers from public.venue_sources v
 where (v.source_slug='agendaq' and v.source_url like 'https://www.agendaq.fr/fr/guide/%')
    or (v.source_slug='nude-places' and v.source_url like 'https://en.wikipedia.org/wiki/%')
 group by v.venue_id
)
update public.directory_social_checks d set evidence=jsonb_set(d.evidence,'{linked_directories}',
 coalesce(d.evidence->'linked_directories','[]'::jsonb)||g.publishers)
from guides g join api_private.directory_social_scope s on s.kind='venue' and s.entity_id=g.venue_id
where d.kind=s.kind and d.entity_id=s.entity_id and d.checked_at is not null
 and d.evidence->>'newsStatus'='unavailable'
 and not coalesce(d.evidence->'linked_directories','[]'::jsonb) @> g.publishers
 and d.evidence->>'checked_url' is not distinct from s.website;
