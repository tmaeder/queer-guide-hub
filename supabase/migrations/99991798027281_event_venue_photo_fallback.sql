-- Event images: venue photo fallback, and logo batches of 12 (2026-12-23).
--
-- 1. An upcoming event with no image whose own pages carry no artwork shows its
--    venue's photo. Measured on prod: 1,473 live events have no image; 367 sit
--    at a venue that has a photo, and the event image lane already tried 365 of
--    them and found nothing ("no_usable_evidence"). The photo is the one the
--    venue page already shows, so nothing new becomes public. Only events the
--    lane has tried (last_outcome = 'no_change') are filled, so event artwork
--    always gets the first chance; the stamp in field_provenance.images says
--    where the picture came from. Same venue rules as venue photos: not
--    merged, not closed, not safety-gated, never a cruising area or toilet.
--    Batch 100 per run: a prod dry run filled 150 in 81 s (events UPDATE
--    triggers), so 100 keeps a run near a minute under its 170 s limit.
--
-- 2. logo_quality_claim() capped every claim at 4, so enrich-logos asking for
--    12 still got 4 (organizations ran 4 jobs per run with hundreds pending).
--    The cap is now 12: the worker runs 4 in parallel, ~1 minute per call,
--    inside the 10-minute lease. logo_quality_repair asks for 4 and is unchanged.

create or replace function public.run_event_venue_photo_fallback(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare v_updated integer;
begin
  with c as (
    select e.id, v.id as venue_id, v.images[1] as image
      from public.events e
      join public.venues v on v.id = e.venue_id
      join public.event_gap_queue q on q.event_id = e.id and q.lane = 'image'
     where e.duplicate_of_id is null
       and e.status = 'active'
       and coalesce(e.end_date, e.start_date) >= now()
       and (e.images is null or cardinality(e.images) = 0)
       and q.last_outcome = 'no_change'
       and v.duplicate_of_id is null
       and v.closed_at is null
       and not v.safety_gated
       and coalesce(v.category, '') not in ('cruising', 'toilet')
       and cardinality(v.images) > 0
       and v.images[1] ~ '^https://'
     order by e.start_date
     limit least(greatest(coalesce(p_limit, 1), 1), 300)
     for update of e skip locked
  )
  update public.events e
     set images = array[c.image],
         field_provenance = coalesce(e.field_provenance, '{}'::jsonb)
           || jsonb_build_object('images', jsonb_build_object(
                'source', 'venue_photo', 'venue_id', c.venue_id, 'at', now()))
    from c
   where e.id = c.id;
  get diagnostics v_updated = row_count;
  return jsonb_build_object('updated', v_updated);
end
$$;
revoke all on function public.run_event_venue_photo_fallback(integer) from public, anon, authenticated;
grant execute on function public.run_event_venue_photo_fallback(integer) to service_role;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Event images: venue photo fallback', 'event_venue_photo_fallback',
  jsonb_build_object('type', 'cron', 'jobname', 'event_venue_photo_fallback',
    'command', 'SET statement_timeout=''170s''; select public.run_event_venue_photo_fallback(100)'),
  true, '{"type":"schedule"}'::jsonb, '37 * * * *', '[]'::jsonb, 'system',
  'Hourly: an upcoming event with no image, whose own pages had no artwork, shows its venue''s photo (stamped source venue_photo).',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'event_venue_photo_fallback') then
    perform cron.schedule('event_venue_photo_fallback', '37 * * * *',
      $cmd$SET statement_timeout='170s'; select public.run_event_venue_photo_fallback(100)$cmd$);
  end if;
end
$cron$;

do $patch$
declare
  v_def text := pg_get_functiondef('public.logo_quality_claim(text,integer)'::regprocedure);
  v_from text := 'limit greatest(1,least(p_limit,4))';
  v_to text := 'limit greatest(1,least(p_limit,12))';
begin
  if position(v_to in v_def) > 0 then
    raise notice 'logo_quality_claim: cap already 12';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'logo_quality_claim: anchor % does not occur exactly once', v_from;
  end if;
  execute replace(v_def, v_from, v_to);
end
$patch$;

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'event_venue_photo_fallback' and active) then
    raise exception 'event venue photo fallback: no active cron';
  end if;
  if has_function_privilege('anon', 'public.run_event_venue_photo_fallback(integer)', 'execute') then
    raise exception 'event venue photo fallback: reachable by anon';
  end if;
  if position('least(p_limit,12)' in regexp_replace(pg_get_functiondef('public.logo_quality_claim(text,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'logo_quality_claim: cap not raised';
  end if;
end
$verify$;
