-- Glossary tags on venues, events and organizations from their own structured
-- fields, plus a review route for every other tag the catalogue linker finds.
--
-- WHAT EXISTED (read on prod 2026-12-23, pg_get_functiondef, not repo files):
--   * api_private.entity_tags_before_write (trigger zzzzzzzzz_entity_tags on
--     events / venues / organizations) is the ONE writer of entity `tags`; the
--     AFTER trigger mirrors `tags` into unified_tag_assignments. Its evidence
--     sources: target_groups + services (any resolvable tag), amenities (kink
--     registry only), and public.entity_tag_rules (25 hand-written regexes —
--     the "small selection"; run_kink_tag_fill now just re-touches rows).
--   * api_private.check_catalogue_tags (cron catalogue_knowledge_tag_check)
--     already scans every active tag (7,542 names + approved aliases +
--     translations) against these entities and stores `candidates` and the
--     precision-gated `linked_tags` in api_private.catalogue_tag_checks. It
--     feeds tag-page knowledge links only and never writes entity tags.
--
-- MEASURED GAP (prod, 2026-12-23):
--   type          live    with tags  linked pairs  linked, not assigned
--   venue        105,634   34,333     88,285        38,906 (66 tags)
--   event         13,223    6,359     12,727         1,835 (68 tags)
--   organization   7,884    4,494     12,281         5,102 (21 tags)
-- Nearly all of the gap is the entity's own controlled-vocabulary fields
-- (venue category / amenities / accessibility, event_type, organization roles)
-- that the linker matches and the trigger never reads.
--
-- PRECISION — why a read-per-value map and not "resolve the label":
-- every distinct value of those fields was resolved to a tag and hand-read
-- (~140 values). Resolving by name is WRONG for: venue category `toilet`
-- (1,803 refuge-restroom rows) -> `toilet`, the human-toilet play role;
-- category `salon` (hair salons) -> `salon`, a rope-bondage social;
-- event_type `pride` / `sports` -> `news-pride` / `news-sports`, news facets.
-- Adult or sensitive targets (cruising, fetish, retreat, darkroom, private
-- cabins, cruising-area, PrEP/PEP/HIV/STI services, drug checking) are left
-- out: they stay with the kink registry and human review, so nothing new
-- becomes visible on a public surface. Every row seeded below was read and
-- is the field's own meaning. A new field value is never applied until a
-- row is added here.
--
-- Organization roles were sampled by name (12-14 each): advocacy 13/14 and
-- publisher 14/14 are applied, organizer 12/12; `support` (~8/12, a plastic
-- surgeon, "Queer Media"), `community` (an insurance agency, a mortgage
-- broker) and `hotel` (private-room listings) are NOT. Venue `outdoor` and
-- `community_center` mirror the category exactly, misfiles included (towns
-- filed as outdoor, sexual-health clinics as community centres): the tag
-- makes the same claim the category already publishes; fix the category.
--
-- FREE TEXT IS NOT AUTO-APPLIED: the linker's name-only `candidates` are
-- 860,563 event / 197,823 venue / 38,875 organization pairs, and a hand-read
-- sample of 30 was about half wrong (`Perception`, `Cover`, `S`, `Restrooms`
-- on a pizzeria, `Bar` / `Nightclub` on events, `LGBTQ+ Buddhists` on a
-- person). They are neither applied nor queued (that would be a flood no one
-- drains). What the linker DOES accept (`linked_tags`) and the map does not
-- cover (enabled or disabled) goes to the existing entity-tag review queue
-- (tag_suggestions, source entity-tag-rules-v1), 50 per run, never re-proposed.
--
-- TOMBSTONES: the trigger already records an editor's removal as a rejected
-- tag_suggestions row; the mapped loop and the backfill both skip rejected
-- pairs. The review arm skips any pair that ever had a suggestion row.

select set_config('app.actor', 'migration:99991798051538_entity_tag_field_map', true);

-- ---------------------------------------------------------------------------
-- A. The map.
-- ---------------------------------------------------------------------------
create table if not exists public.entity_tag_field_map (
  entity_type text not null check (entity_type in ('event', 'venue', 'organization')),
  field text not null check (field in ('category', 'amenities', 'accessibility_attributes', 'roles', 'event_type')),
  value text not null,
  tag_id uuid not null references public.unified_tags(id) on delete cascade,
  enabled boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  primary key (entity_type, field, value)
);
comment on table public.entity_tag_field_map is
  'Controlled-vocabulary field value -> glossary tag, read one by one. Read by api_private.entity_tags_before_write. Add a row to tag a new value; never resolve labels by name (toilet/salon/pride resolve to the wrong sense).';

alter table public.entity_tag_field_map enable row level security;
revoke all on public.entity_tag_field_map from public, anon, authenticated;
grant select on public.entity_tag_field_map to authenticated;
drop policy if exists entity_tag_field_map_admin_read on public.entity_tag_field_map;
create policy entity_tag_field_map_admin_read on public.entity_tag_field_map
  for select to authenticated using (public.has_role_jwt('admin'::public.app_role));

insert into public.entity_tag_field_map (entity_type, field, value, tag_id, note)
select m.entity_type, m.field, m.value, t.id, 'hand-read 2026-12-23'
from (values
  ('venue','category','bar','bar'),
  ('venue','category','hotel','hotel'),
  ('venue','category','restaurant','restaurant'),
  ('venue','category','club','nightclub'),
  ('venue','category','outdoor','outdoor'),
  ('venue','category','shop','shop'),
  ('venue','category','sauna','sauna'),
  ('venue','category','cafe','cafe'),
  ('venue','category','gym','gym'),
  ('venue','category','theater','theatre'),
  ('venue','category','community_center','community-center'),
  ('venue','category','gallery','art-gallery'),
  ('venue','amenities','outdoor-seating','outdoor-seating'),
  ('venue','amenities','cocktails','cocktails'),
  ('venue','amenities','beer','beer'),
  ('venue','amenities','food-service','food-service'),
  ('venue','amenities','coffee','coffee'),
  ('venue','amenities','live-music','live-music'),
  ('venue','amenities','steam-room','steam-room'),
  ('venue','amenities','restaurant','restaurant'),
  ('venue','amenities','drag-shows','drag-show'),
  ('venue','amenities','sauna','sauna'),
  ('venue','amenities','dance-floor','dance-floor'),
  ('venue','amenities','happy-hour','happy-hour'),
  ('venue','amenities','karaoke','karaoke'),
  ('venue','amenities','pool','pool'),
  ('venue','amenities','parking','parking'),
  ('venue','amenities','breakfast','breakfast'),
  ('venue','amenities','adults-only','adults-only'),
  ('venue','amenities','gym','gym'),
  ('venue','amenities','family-friendly','family-friendly'),
  ('venue','amenities','spa','spa'),
  ('venue','amenities','rapid-test','rapid-test'),
  ('venue','amenities','free-testing','free-testing'),
  ('venue','amenities','walk-in','walk-in'),
  ('venue','amenities','no-referral-needed','no-referral-needed'),
  ('venue','amenities','hepatitis-testing','hepatitis-testing'),
  ('venue','amenities','self-test','self-test'),
  ('venue','amenities','gender-affirming-care','gender-affirming-care'),
  ('venue','amenities','appointment-required','appointment-required'),
  ('venue','amenities','prevention-referral','prevention-referral'),
  ('venue','amenities','tuberculosis-services','tuberculosis-services'),
  ('venue','amenities','abortion-care','abortion-care'),
  ('venue','amenities','vaccination','vaccination'),
  ('venue','amenities','sti-treatment','sti-treatment'),
  ('venue','accessibility_attributes','wheelchair-accessible','wheelchair-accessible'),
  ('venue','accessibility_attributes','elevator-access','elevator-access'),
  ('venue','accessibility_attributes','ramp-access','ramp-access'),
  ('venue','accessibility_attributes','accessible-parking','accessible-parking'),
  ('venue','accessibility_attributes','service-animals-welcome','service-animals-welcome'),
  ('event','accessibility_attributes','wheelchair-accessible','wheelchair-accessible'),
  ('event','accessibility_attributes','accessible-seating','accessible-seating'),
  ('event','accessibility_attributes','audio-description','audio-description'),
  ('event','accessibility_attributes','elevator-access','elevator-access'),
  ('event','accessibility_attributes','ramp-access','ramp-access'),
  ('event','accessibility_attributes','service-animals-welcome','service-animals-welcome'),
  ('event','accessibility_attributes','accessible-parking','accessible-parking'),
  ('event','event_type','drag','drag'),
  ('event','event_type','party','party'),
  ('event','event_type','social','social'),
  ('event','event_type','community','community'),
  ('event','event_type','cruise','cruise'),
  ('event','event_type','tour','tour'),
  ('event','event_type','film','film'),
  ('event','event_type','festival','festival'),
  ('event','event_type','theater','theatre'),
  ('event','event_type','workshop','workshop'),
  ('event','event_type','comedy','comedy'),
  ('event','event_type','meetup','meetup'),
  ('event','event_type','art','art'),
  ('event','event_type','conference','conference'),
  ('event','event_type','fair','fair'),
  ('event','event_type','concert','concert'),
  ('event','event_type','fundraiser','fundraiser'),
  ('event','event_type','exhibition','exhibition'),
  ('organization','roles','advocacy','advocacy'),
  ('organization','roles','organizer','organizer'),
  ('organization','roles','publisher','publisher')
) m(entity_type, field, value, slug)
join public.unified_tags t on t.slug = m.slug and t.status = 'active' and t.merged_into_id is null
  and not t.is_adult and not t.is_sensitive
on conflict (entity_type, field, value) do nothing;

-- Measured and REJECTED, kept as disabled rows so the decision is on record
-- and the review arm below does not re-propose the same pairs one by one.
insert into public.entity_tag_field_map (entity_type, field, value, tag_id, enabled, note)
select m.entity_type, m.field, m.value, t.id, false, m.note
from (values
  ('organization','roles','support','support','sampled ~8/12: includes a plastic surgeon, a media outlet'),
  ('organization','roles','community','community','sampled: includes an insurance agency and a mortgage broker'),
  ('organization','roles','hotel','hotel','sampled: includes private-room listings')
) m(entity_type, field, value, slug, note)
join public.unified_tags t on t.slug = m.slug
on conflict (entity_type, field, value) do nothing;

-- ---------------------------------------------------------------------------
-- B. Teach the tagging trigger to read the map. Patched in place, exactly
--    once per anchor, so the reviewed body is not restated.
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_src text;
  v_loop_anchor constant text := ' FOR c IN SELECT * FROM public.entity_tag_candidates(';
  v_ret_anchor constant text := 'AND v_row->''services'' IS NOT DISTINCT FROM v_old->''services'' THEN RETURN NEW;';
  v_loop constant text := $blk$ -- Controlled-vocabulary fields read one by one in public.entity_tag_field_map.
 FOR c IN
   SELECT DISTINCT t.id tag_id,t.slug,m.field,m.value label FROM public.entity_tag_field_map m
   JOIN public.unified_tags t ON t.id=m.tag_id AND t.status='active' AND t.merged_into_id IS NULL
     AND NOT t.is_adult AND NOT t.is_sensitive
     AND coalesce(t.enrichment_status#>>'{directory_review,require_assignment_review}','false')<>'true'
   WHERE m.enabled AND m.entity_type=v_type
     AND CASE jsonb_typeof(v_row->m.field) WHEN 'array' THEN (v_row->m.field) ? m.value
       WHEN 'string' THEN v_row->>m.field=m.value ELSE false END
 LOOP
   IF NOT c.slug=ANY(v_out) AND NOT EXISTS(SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=NEW.id
     AND q.entity_type IN (v_type,TG_TABLE_NAME) AND q.tag_id=c.tag_id AND q.status='rejected') THEN
     v_out:=array_append(v_out,c.slug);
     v_evidence:=v_evidence||jsonb_build_object(c.slug,jsonb_build_object('source_url',v_url,'excerpt',c.field||': '||c.label,
       'context','field','facet','field','origin','mapped-field','fingerprint',md5(c.field||'|'||c.label)));
   END IF;
 END LOOP;

$blk$;
  v_ret constant text := $blk$AND v_row->'services' IS NOT DISTINCT FROM v_old->'services'
    AND v_row->'category' IS NOT DISTINCT FROM v_old->'category'
    AND v_row->'roles' IS NOT DISTINCT FROM v_old->'roles'
    AND v_row->'event_type' IS NOT DISTINCT FROM v_old->'event_type'
    AND v_row->'accessibility_attributes' IS NOT DISTINCT FROM v_old->'accessibility_attributes' THEN RETURN NEW;$blk$;
begin
  -- functiondef-assert-ok: the idempotency check and the anchor counts must run on the same raw source that replace() rewrites and executes.
  v_src := pg_get_functiondef('api_private.entity_tags_before_write()'::regprocedure);
  if position('public.entity_tag_field_map' in v_src) > 0 then
    raise notice 'entity_tags_before_write already reads entity_tag_field_map';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_loop_anchor, ''))) / length(v_loop_anchor) <> 1 then
    raise exception 'entity_tags_before_write: loop anchor not found exactly once';
  end if;
  if (length(v_src) - length(replace(v_src, v_ret_anchor, ''))) / length(v_ret_anchor) <> 1 then
    raise exception 'entity_tags_before_write: early-return anchor not found exactly once';
  end if;
  v_src := replace(v_src, v_loop_anchor, v_loop || v_loop_anchor);
  v_src := replace(v_src, v_ret_anchor, v_ret);
  execute v_src;
end
$patch$;

-- ---------------------------------------------------------------------------
-- C. Backfill + review arm. Work list = missing pairs, so it terminates.
-- ---------------------------------------------------------------------------
-- Safety-gated rows are skipped: a guard trigger on venues refuses any update
-- of a gated row whose metadata still carries a precise location, and gated
-- rows are tagged by the trigger on their next real write anyway.
create table if not exists api_private.entity_tag_field_state (
  id boolean primary key default true check (id),
  last_run jsonb not null,
  last_run_at timestamptz not null default now(),
  cursor jsonb not null default '{}'
);
revoke all on api_private.entity_tag_field_state from public, anon, authenticated;

-- Every live entity missing a tag its own mapped field implies, unless an
-- editor rejected that tag there. Equi-join over unnested values: an OR join
-- over the three fields timed out at 45 s on venues.
create or replace function api_private.entity_tag_field_pending(p_type text)
returns setof uuid
language sql
stable
set search_path to ''
as $$
  with m as (
    select m.field, m.value, t.id tag_id, t.slug
    from public.entity_tag_field_map m
    join public.unified_tags t on t.id = m.tag_id and t.status = 'active' and t.merged_into_id is null
      and not t.is_adult and not t.is_sensitive
      and coalesce(t.enrichment_status#>>'{directory_review,require_assignment_review}','false') <> 'true'
    where m.enabled and m.entity_type = p_type
  ), src as (
    select v.id, v.tags, x.field, x.value from public.venues v
    cross join lateral (select 'category'::text, v.category
      union all select 'amenities', a from unnest(v.amenities) a
      union all select 'accessibility_attributes', a from unnest(v.accessibility_attributes) a) x(field, value)
    where p_type = 'venue' and v.duplicate_of_id is null and v.closed_at is null and not v.safety_gated
      and v.review_status is distinct from 'archived'
    union all
    select e.id, e.tags, x.field, x.value from public.events e
    cross join lateral (select 'event_type'::text, e.event_type
      union all select 'accessibility_attributes', a from unnest(e.accessibility_attributes) a) x(field, value)
    where p_type = 'event' and e.duplicate_of_id is null and e.status = 'active' and not e.safety_gated
    union all
    select o.id, o.tags, 'roles', r from public.organizations o cross join lateral unnest(o.roles) r
    where p_type = 'organization' and o.duplicate_of_id is null and o.status = 'active' and not o.safety_gated
  )
  select s.id from src s join m on m.field = s.field and m.value = s.value
  where not m.slug = any(coalesce(s.tags, '{}'))
    and not exists (select 1 from public.tag_suggestions q where q.entity_id = s.id
      and q.entity_type in (p_type, p_type || 's') and q.tag_id = m.tag_id and q.status = 'rejected')
  group by s.id
$$;

create or replace function api_private.run_entity_tag_field_backfill(p_batch integer default 300)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_mode text := coalesce((select conditions->>'mode' from public.admin_automations
    where slug = 'entity_tag_field_backfill' and jsonb_typeof(conditions) = 'object'), 'dry_run');
  v_batch integer := greatest(1, least(coalesce(p_batch, 300), 300));
  v_type text;
  v_work text;
  v_ids uuid[];
  v_total integer;
  v_pending jsonb := '{}';
  v_touched integer := 0;
  v_queued integer := 0;
  v_still integer := 0;
  v_failed integer := 0;
  v_cursor jsonb := coalesce((select cursor from api_private.entity_tag_field_state where id), '{}');
  v_id uuid;
  v_prior text := coalesce(current_setting('app.entity_tag_mode', true), '');
  v_result jsonb;
  r record;
begin
  perform public.assert_admin_or_internal();
  if v_mode not in ('dry_run', 'full') then raise exception 'invalid mode %', v_mode; end if;

  -- 1. Mapped structured fields: re-run the tagging trigger on rows missing a mapped tag.
  foreach v_type in array array['organization', 'event', 'venue'] loop
    -- Cursor-ordered so a row that keeps failing cannot starve the batch.
    select (array_agg(id order by (id <= coalesce((v_cursor->>v_type)::uuid, '00000000-0000-0000-0000-000000000000')), id))[1:v_batch],
           count(*) into v_ids, v_total
      from api_private.entity_tag_field_pending(v_type) id;
    v_pending := v_pending || jsonb_build_object(v_type, v_total);
    if v_total > 0 then v_work := v_type; exit; end if;
  end loop;

  if v_work is not null and v_mode = 'full' then
    perform set_config('app.actor', 'job:entity_tag_field_backfill', true);
    perform set_config('app.entity_tag_mode', 'legacy', true);
    foreach v_id in array v_ids loop
      begin
        if v_work = 'venue' then update public.venues set tags = tags where id = v_id;
        elsif v_work = 'event' then update public.events set tags = tags where id = v_id;
        else update public.organizations set tags = tags where id = v_id;
        end if;
        v_touched := v_touched + 1;
      exception when others then
        v_failed := v_failed + 1;
      end;
    end loop;
    perform set_config('app.entity_tag_mode', v_prior, true);
    v_cursor := v_cursor || jsonb_build_object(v_work, v_ids[cardinality(v_ids)]);
    -- A row the trigger refused to tag would be re-selected forever; report it.
    select count(*) into v_still from api_private.entity_tag_field_pending(v_work) id where id = any(v_ids);
  end if;

  -- 2. Everything else the catalogue linker accepted: review, never auto.
  --    Only once the field backfill has drained (measured ~35 s per call).
  if v_mode = 'full' and v_work is null then
    for r in
      select c.content_type, c.entity_id, t.id tag_id, t.slug
      from api_private.catalogue_tag_checks c
      cross join lateral unnest(c.linked_tags) l(tag_id)
      join public.unified_tags t on t.id = l.tag_id and t.status = 'active' and t.merged_into_id is null
        and not t.is_adult and not t.is_sensitive and t.slug not like 'news-%'
      where c.content_type in ('venue', 'event', 'organization')
        and not exists (select 1 from public.entity_tag_field_map m where m.tag_id = t.id and m.entity_type = c.content_type)
        and not exists (select 1 from public.unified_tag_assignments a where a.entity_id = c.entity_id and a.tag_id = t.id)
        and not exists (select 1 from public.tag_suggestions q where q.entity_id = c.entity_id and q.tag_id = t.id)
        and case c.content_type
          when 'venue' then exists (select 1 from public.venues v where v.id = c.entity_id and v.duplicate_of_id is null and v.closed_at is null)
          when 'event' then exists (select 1 from public.events e where e.id = c.entity_id and e.duplicate_of_id is null and e.status = 'active')
          else exists (select 1 from public.organizations o where o.id = c.entity_id and o.duplicate_of_id is null and o.status = 'active')
        end
      limit 50
    loop
      perform api_private.queue_entity_tag(r.content_type, r.entity_id, r.tag_id, r.slug,
        jsonb_build_object('origin', 'catalogue-linked', 'excerpt', 'Matched by the catalogue tag linker',
          'fingerprint', md5('catalogue-linked|' || r.tag_id::text)));
      v_queued := v_queued + 1;
    end loop;
  end if;

  v_result := jsonb_build_object('mode', v_mode, 'entity_type', v_work, 'pending', v_pending,
    'selected', coalesce(cardinality(v_ids), 0), 'touched', v_touched, 'failed', v_failed, 'still_missing', v_still,
    'queued_for_review', v_queued);
  if v_mode = 'full' then
    insert into api_private.entity_tag_field_state (id, last_run, last_run_at, cursor) values (true, v_result, now(), v_cursor)
    on conflict (id) do update set last_run = excluded.last_run, last_run_at = excluded.last_run_at, cursor = excluded.cursor;
  end if;
  return v_result;
end
$$;

create or replace function public.run_entity_tag_field_backfill(p_batch integer default 300)
returns jsonb
language sql
set search_path to ''
as $$ select api_private.run_entity_tag_field_backfill(p_batch) $$;

revoke all on function api_private.entity_tag_field_pending(text) from public, anon, authenticated;
revoke all on function api_private.run_entity_tag_field_backfill(integer) from public, anon, authenticated;
revoke all on function public.run_entity_tag_field_backfill(integer) from public, anon, authenticated;
grant execute on function public.run_entity_tag_field_backfill(integer) to service_role;

-- ---------------------------------------------------------------------------
-- D. Sentinel. Cheap (reads the last run), and reports its denominators so an
--    empty map or a backfill that never ran cannot read as clean.
-- ---------------------------------------------------------------------------
create or replace function public.entity_tag_coverage_signals()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'probe_ok', true,
    'map_rows', (select count(*) from public.entity_tag_field_map where enabled),
    'map_unsafe_rows', (select count(*) from public.entity_tag_field_map m join public.unified_tags t on t.id = m.tag_id
       where m.enabled and (t.is_adult or t.is_sensitive or t.status <> 'active' or t.merged_into_id is not null)),
    'trigger_reads_map', position('public.entity_tag_field_map' in
       regexp_replace(pg_get_functiondef('api_private.entity_tags_before_write()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0,
    'last_run', (select last_run from api_private.entity_tag_field_state where id),
    'last_run_at', (select last_run_at from api_private.entity_tag_field_state where id),
    'review_open', (select count(*) from public.tag_suggestions where source = 'entity-tag-rules-v1'
       and status = 'pending' and metadata->>'origin' = 'catalogue-linked')
  )
$$;
revoke all on function public.entity_tag_coverage_signals() from public, anon, authenticated;
grant execute on function public.entity_tag_coverage_signals() to service_role;

-- ---------------------------------------------------------------------------
-- E. Schedule (registry row + cron in one file).
-- ---------------------------------------------------------------------------
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Entity tag field backfill', 'entity_tag_field_backfill',
  jsonb_build_object('type', 'cron', 'command', 'SELECT public.run_entity_tag_field_backfill(300)', 'jobname', 'entity_tag_field_backfill'),
  true, '{"type":"schedule"}'::jsonb, '7-57/10 * * * *', '{"mode":"full"}'::jsonb, 'system',
  'Every 10 min: re-runs the entity tagging trigger on up to 300 venues/events/organizations missing a tag from entity_tag_field_map (hand-read field value -> tag), and queues up to 50 other catalogue-linker matches for review. conditions.mode dry_run|full.',
  3
)
on conflict (slug) do nothing;

select cron.schedule('entity_tag_field_backfill', '7-57/10 * * * *', 'SELECT public.run_entity_tag_field_backfill(300)');

-- ---------------------------------------------------------------------------
-- F. Postconditions.
-- ---------------------------------------------------------------------------
do $verify$
declare s jsonb;
begin
  s := public.entity_tag_coverage_signals();
  if (s->>'map_rows')::int < 60 then raise exception 'P1 failed: map has % rows', s->>'map_rows'; end if;
  if (s->>'map_unsafe_rows')::int <> 0 then raise exception 'P2 failed: % map rows point at adult/sensitive/inactive tags', s->>'map_unsafe_rows'; end if;
  if (s->>'trigger_reads_map')::boolean is not true then raise exception 'P3 failed: trigger does not read the map'; end if;
  if exists (select 1 from public.entity_tag_field_map m join public.unified_tags t on t.id = m.tag_id
             where t.slug in ('toilet', 'salon', 'news-pride', 'news-sports', 'cruising', 'fetish', 'retreat')) then
    raise exception 'P4 failed: a measured wrong-sense or adult mapping is present';
  end if;
end
$verify$;
