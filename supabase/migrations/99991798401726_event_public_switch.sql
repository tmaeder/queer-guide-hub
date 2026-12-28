-- events.is_public must hide an event.
--
-- The CMS switch "Public" only wrote the column. The read policy checked
-- safety_gated alone, the search index and its trigger ignored the column, and
-- the security definer functions and the edge (service role) skip RLS anyway.
-- On 2026-12-27 anonymous visitors could read 586 non-public events.
--
-- 1. Two restrictive read policies. They narrow the existing ones, so the
--    safety gates stay as they are. A non-public event stays readable for its
--    creator, members of its group and staff.
-- 2. Tables that repeat an event's content follow its visibility.
-- 3. The search index leaves non-public events out, and changing the switch
--    re-indexes the event.
-- 4. Every security definer function that returns or counts events for
--    visitors or members checks the switch. get_my_agenda and the data export
--    are unchanged: they return a person's own entries.
-- The edge filters in functions/_lib/sitemap.ts (fetchRows).

begin;
set local lock_timeout = '15s';

drop policy if exists events_public_switch_anon on public.events;
create policy events_public_switch_anon on public.events
  as restrictive for select to anon using (is_public);

drop policy if exists events_public_switch_member on public.events;
create policy events_public_switch_member on public.events
  as restrictive for select to authenticated using (
    is_public
    or created_by = (select auth.uid())
    or (select api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]))
    or (group_id is not null and exists (
      select 1 from public.group_memberships gm
      where gm.group_id = events.group_id and gm.user_id = (select auth.uid())))
  );

-- The inner select runs under the caller's own event policies.
drop policy if exists event_sources_follow_event on public.event_sources;
create policy event_sources_follow_event on public.event_sources
  as restrictive for select to anon, authenticated using (
    (select api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]))
    or exists (select 1 from public.events e where e.id = event_sources.event_id));

drop policy if exists event_personality_links_follow_event on public.event_personality_links;
create policy event_personality_links_follow_event on public.event_personality_links
  as restrictive for select to anon, authenticated using (
    exists (select 1 from public.events e where e.id = event_personality_links.event_id));

drop policy if exists content_translations_follow_event on public.content_translations;
create policy content_translations_follow_event on public.content_translations
  as restrictive for select to anon, authenticated using (
    table_name <> 'events'
    or (select api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]))
    or exists (select 1 from public.events e where e.id = content_translations.record_id));

do $patch$
declare
  src text;
  part record;
begin
  for part in select * from (values
    ('public.search_documents_index_events(uuid)',
     $a$where e.duplicate_of_id is null$a$, $b$where e.is_public and e.duplicate_of_id is null$b$),
    ('api_private.bluesky_mentions_for(text,uuid,integer)',
     $a$not e.safety_gated and e.seo_indexable$a$, $b$e.is_public and not e.safety_gated and e.seo_indexable$b$),
    ('api_private.bluesky_activity_subject(text,uuid)',
     $a$not e.safety_gated and e.seo_indexable$a$, $b$e.is_public and not e.safety_gated and e.seo_indexable$b$),
    ('api_private.city_markable_totals(uuid)',
     $a$FROM events          WHERE city_id = p_city_id$a$, $b$FROM events          WHERE is_public AND city_id = p_city_id$b$),
    ('api_private.festival_programme_coverage(uuid)',
     $a$where requested.id = p_event_id$a$,
     $b$where requested.id = p_event_id and requested.is_public and edition.is_public$b$),
    ('api_private.gated_count_for_location(uuid,uuid)',
     $a$where e.city_id = p_city_id and e.safety_gated$a$, $b$where e.is_public and e.city_id = p_city_id and e.safety_gated$b$),
    ('api_private.gated_count_for_location(uuid,uuid)',
     $a$where e.country_id = p_country_id and e.safety_gated$a$,
     $b$where e.is_public and e.country_id = p_country_id and e.safety_gated$b$),
    ('api_private.gated_count_for_location(uuid,uuid)',
     $a$from public.events e where e.safety_gated$a$, $b$from public.events e where e.is_public and e.safety_gated$b$),
    ('api_private.gated_entity_exists(text,text)',
     $a$from public.events where slug=p_slug$a$, $b$from public.events where is_public and slug=p_slug$b$),
    ('api_private.get_entity_tag_facets(text,uuid)',
     $a$WHERE e.id=p_entity_id AND e.status='active'$a$, $b$WHERE e.is_public AND e.id=p_entity_id AND e.status='active'$b$),
    ('api_private.get_homepage_stats()',
     $a$(select count(*) from events where duplicate_of_id is null)$a$,
     $b$(select count(*) from events where is_public and duplicate_of_id is null)$b$),
    ('api_private.get_homepage_stats()',
     $a$and start_date >= now()$a$, $b$and is_public and start_date >= now()$b$),
    ('api_private.get_milestone(text,text)',
     $a$and e.duplicate_of_id is null$a$, $b$and e.is_public and e.duplicate_of_id is null$b$),
    ('api_private.get_shared_trip_view(text)',
     $a$case when e.safety_gated and v_anon then null$a$,
     $b$case when not e.is_public or (e.safety_gated and v_anon) then null$b$),
    ('api_private.get_trending_entities(text[],text,integer)',
     $a$AND COALESCE(e.safety_gated, false) = false$a$,
     $b$AND COALESCE(e.is_public, true) AND COALESCE(e.safety_gated, false) = false$b$),
    ('api_private.entities_in_polygon(text,text,integer)',
     $a$where p_entity_type in ('event','*')$a$, $b$where e.is_public and p_entity_type in ('event','*')$b$),
    ('api_private.entities_along_route(text,integer,text[],integer)',
     $a$where 'event' = any(p_entity_types)$a$, $b$where e.is_public and 'event' = any(p_entity_types)$b$),
    ('public.nearby_map_points(double precision,double precision,double precision,integer)',
     $a$and e.status = 'active'$a$, $b$and e.is_public and e.status = 'active'$b$),
    ('public.observance_gated_count(uuid,date,date)',
     $a$and e.safety_gated$a$, $b$and e.is_public and e.safety_gated$b$),
    ('public.kink_filter_terms_list()',
     $a$and e.status = 'active'$a$, $b$and e.is_public and e.status = 'active'$b$),
    ('public.request_translation(text,uuid,text)',
     $a$and coalesce(end_date, start_date) >= now() - interval '1 day'$a$,
     $b$and is_public and coalesce(end_date, start_date) >= now() - interval '1 day'$b$)
  ) p(fn, old_text, new_text) loop
    src := pg_get_functiondef(part.fn::regprocedure);
    if position(part.new_text in src) > 0 then continue; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
    if (length(src) - length(replace(src, part.old_text, ''))) / length(part.old_text) <> 1 then
      raise exception 'Expected exactly one match in %: %', part.fn, left(part.old_text, 60);
    end if;
    execute replace(src, part.old_text, part.new_text);
  end loop;

  -- The re-index trigger lists its columns twice: which writes, which changes.
  select pg_get_triggerdef(oid) into strict src from pg_trigger
    where tgrelid = 'public.events'::regclass and tgname = 'trg_search_documents_event_upd';
  if position('is_public' in src) = 0 then
    if position(' OF review_status,' in src) = 0
       or position('WHEN (((old.review_status IS DISTINCT FROM' in src) = 0 then
      raise exception 'Unknown shape of trg_search_documents_event_upd';
    end if;
    src := replace(src, 'CREATE TRIGGER', 'CREATE OR REPLACE TRIGGER');
    src := replace(src, ' OF review_status,', ' OF is_public, review_status,');
    src := replace(src, 'WHEN (((old.review_status IS DISTINCT FROM',
      'WHEN (((old.is_public IS DISTINCT FROM new.is_public) OR (old.review_status IS DISTINCT FROM');
    execute src;
  end if;
end
$patch$;

delete from public.search_documents d using public.events e
  where d.entity_type = 'event' and d.entity_id = e.id and not e.is_public;
delete from api_private.kink_filter_count_cache;

do $verify$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'events'
      and policyname in ('events_public_switch_anon', 'events_public_switch_member')
      and permissive = 'RESTRICTIVE' and cmd = 'SELECT') <> 2 then
    raise exception 'The public switch policies on events are missing';
  end if;
  if not exists (select 1 from pg_trigger t join pg_attribute a on a.attrelid = t.tgrelid and a.attname = 'is_public'
      where t.tgname = 'trg_search_documents_event_upd' and a.attnum = any (t.tgattr::int2[])) then
    raise exception 'Changing the public switch does not re-index the event';
  end if;
end
$verify$;

commit;
