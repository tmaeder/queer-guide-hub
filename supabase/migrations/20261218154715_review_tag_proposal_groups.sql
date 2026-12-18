-- Tag proposals: retire or reject four groups the review automation cannot
-- settle. Owner decision 2026-12-18.
--
-- 736 entity-tag-rules-v1 proposals sat in the tags queue. Every one had
-- already been through the review automation, which abstained (model said a
-- person should decide, or the source page did not confirm the tag). These
-- four groups (473 rows, all read by hand) resolve without a person:
--
--   type_redundant (163)  tour / cruise / community / party / workshop on an
--       event already typed exactly that, and news-pride on a pride event.
--       The tag repeats the event type. Retired (superseded), as the existing
--       redundant-Tour rule already retired 290.
--   wrong_facet (20)      news-sports proposed for Orlando Pride SC soccer
--       games: "Pride" matched, and news-* tags are news sections, not event
--       tags. Rejected.
--   queer_friendly (222)  imported 'queer-friendly' labels, mostly Lavender
--       Atlas, on venues and organisations that are themselves queer (gay
--       bars, cruising clubs, LGBT centres, AIDS services). Retired as
--       unverified; the tag is already on ~34,000 records.
--   unmapped (68)         imported labels with no glossary tag (place names,
--       truncated "community-", "lgbtq-"). Retired.
--
-- Nothing is added to or removed from any record's tags. A superseded or
-- rejected row cannot be re-proposed: tag_suggestions is unique on
-- (entity_id, entity_type, suggested_tag_name).
--
-- Policies are named tag_proposal_group:v1:<group>, NOT the existing
-- unsupported_friendly_hint:v1 / unmapped_import_tag:v1: the existing
-- resolver reopens its own friendly-hint retirements when a source URL is
-- present, and most of these have one. Under a distinct name it sees a
-- non-pending row it does not own and drops its check.
--
-- Safeguards mirror reconcile_unmapped_import_tags: skip rows a person has
-- touched, rows carrying a hold flag, and rows whose review job is running;
-- audit every change in admin_review_repairs; close the matching single-item
-- review case. Runs every 15 minutes so new proposals of these shapes never
-- queue; this migration's own call drains the current backlog.
set local lock_timeout = '5s';

create or replace function api_private.tag_proposal_group(s public.tag_suggestions)
returns text language sql stable set search_path = '' as $fn$
  select case
    when s.source is distinct from 'entity-tag-rules-v1' or s.status <> 'pending'
      or s.metadata->>'origin' is distinct from 'imported-tag' then null
    when s.tag_id is null then 'unmapped'
    when t.is_sensitive or t.is_adult then null
    when s.entity_type = 'event' and t.slug = 'news-sports' then 'wrong_facet'
    when s.entity_type = 'event' and (
           (t.slug in ('tour','cruise','community','party','workshop') and e.event_type::text = t.slug)
        or (t.slug = 'news-pride' and e.event_type::text = 'pride')) then 'type_redundant'
    when s.entity_type in ('venue','organization') and t.slug = 'queer-friendly' then 'queer_friendly'
  end
  from (select 1) one
  left join public.unified_tags t on t.id = s.tag_id
  left join public.events e on s.entity_type = 'event' and e.id = s.entity_id
$fn$;

create or replace function api_private.retire_tag_proposal_groups(p_batch integer default 100, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  s public.tag_suggestions; c public.admin_review_cases;
  v_group text; v_policy text; v_status text; v_reason text; v_scope text;
  v_before jsonb; v_after jsonb; v_case_after jsonb;
  v_examined int := 0; v_resolved int := 0; v_skipped int := 0; v_cases int := 0;
  v_by jsonb := '{}';
  flags constant text[] := array['manual_hold','manual_review_required','requires_confirm','force_review',
    'human_reviewed','governance_resolution','hard_blocker'];
begin
  perform public.assert_admin_or_internal();
  if auth.uid() is not null then raise exception 'Internal actor required'; end if;
  if p_batch is null or p_batch not between 0 and 1000 or p_dry_run is null then raise exception 'Invalid batch'; end if;
  if exists (select 1 from public.admin_automations
             where slug in ('review_automatic_resolution','review_tag_proposal_groups') and not enabled) then
    return jsonb_build_object('skipped','paused');
  end if;
  if not pg_try_advisory_xact_lock(hashtext('review_tag_proposal_groups')) then
    return jsonb_build_object('skipped','already_running');
  end if;

  for s in
    select ts.* from public.tag_suggestions ts
    where ts.source = 'entity-tag-rules-v1' and ts.status = 'pending'
      and api_private.tag_proposal_group(ts) is not null
    order by ts.created_at, ts.id limit p_batch
    for update skip locked
  loop
    v_examined := v_examined + 1;
    v_group := api_private.tag_proposal_group(s);
    if s.reviewed_by is not null or s.reviewed_at is not null or s.metadata ?| flags
       or exists (select 1 from public.admin_review_automation_jobs j join public.admin_review_cases held on held.id = j.case_id
                  where held.active and held.case_key = 'tags:' || s.id and j.status = 'running' and j.lease_expires_at > now())
       or exists (select 1 from public.admin_review_cases held where held.active and held.case_key = 'tags:' || s.id
                  and (coalesce(held.item->'meta','{}') ?| flags or coalesce(held.item->'risk_flags','{}') ?| flags or held.item ?| flags))
    then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_policy := 'tag_proposal_group:v1:' || v_group;
    v_status := case v_group when 'wrong_facet' then 'rejected' else 'superseded' end;
    v_reason := case v_group
      when 'type_redundant' then 'auto-resolution: the event type already says this; existing tags preserved'
      when 'wrong_facet'    then 'auto-resolution: news-section tag on an event ("Pride" in a team name); existing tags preserved'
      when 'queer_friendly' then 'auto-resolution: unverified queer-friendly label on a queer venue or organisation; existing tags preserved'
      else                       'auto-resolution: imported label has no glossary tag; existing tags preserved' end;
    v_scope := case v_group
      when 'queer_friendly' then 'Retire unverified machine proposal. Reopen by hand if the place is mainstream and the label is right.'
      when 'unmapped' then 'Unmappable machine hint only. Reopen by hand if a matching tag is created.'
      else 'Machine proposal only; record tags unchanged.' end;
    v_by := jsonb_set(v_by, array[v_group], to_jsonb(coalesce((v_by->>v_group)::int, 0) + 1));
    v_resolved := v_resolved + 1;
    if p_dry_run then continue; end if;

    v_before := to_jsonb(s);
    update public.tag_suggestions
       set status = v_status, reviewed_at = now(), reason = v_reason,
           metadata = metadata || jsonb_build_object('review_resolution', jsonb_build_object(
             'policy', v_policy, 'at', now(), 'human_reviewed', false, 'scope', v_scope))
     where id = s.id
    returning to_jsonb(tag_suggestions) into v_after;
    if v_after - array['status','reviewed_at','reason','metadata'] is distinct from v_before - array['status','reviewed_at','reason','metadata']
       or (v_after->'metadata') - 'review_resolution' is distinct from (v_before->'metadata') then
      raise exception 'tag proposal retirement changed protected facts %', s.id;
    end if;
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
      values ('tag_suggestion', s.id, v_policy, v_before, v_after);
    delete from api_private.unmapped_import_tag_checks where suggestion_id = s.id;

    for c in select * from public.admin_review_cases
             where active and case_key = 'tags:' || s.id and family = 'record'
               and item->>'id' = s.id::text and item->>'queue_type' = 'tags'
               and case when jsonb_typeof(members) = 'array' then jsonb_array_length(members) = 1 else false end
             for update skip locked
    loop
      update public.admin_review_cases set active = false, updated_at = now() where id = c.id
      returning to_jsonb(admin_review_cases) into v_case_after;
      insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
        values ('review_case', c.id, v_policy || ':case', to_jsonb(c), v_case_after);
      v_cases := v_cases + 1;
    end loop;
  end loop;

  return jsonb_build_object('dry_run', p_dry_run, 'items_examined', v_examined, 'resolved', v_resolved,
    'by_group', v_by, 'skipped_held', v_skipped, 'cases_closed', v_cases);
end $fn$;

revoke all on function api_private.tag_proposal_group(public.tag_suggestions),
  api_private.retire_tag_proposal_groups(integer, boolean) from public, anon, authenticated, service_role;

-- Drain the current backlog, recording whose tags exist so P2 can prove none moved.
create temp table _tpg_tags on commit drop as
  select a.entity_id, a.tag_id, count(*) n from public.unified_tag_assignments a
  where a.entity_id in (select entity_id from public.tag_suggestions where source = 'entity-tag-rules-v1' and status = 'pending')
  group by 1, 2;

select api_private.retire_tag_proposal_groups(1000, false);

-- Recurring: registry row first, then the cron it describes.
insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('review_tag_proposal_groups', 'Retire settled tag proposal groups',
  'Retire tag proposals that repeat the event type, carry an unverified queer-friendly label or map to no tag; reject news-sports on events. Record tags are never changed.',
  'system', true, '{"type":"schedule"}', '[]',
  '{"fn":"api_private.retire_tag_proposal_groups","type":"cron","command":"set statement_timeout=''45s''; select api_private.retire_tag_proposal_groups(100,false);","jobname":"review_tag_proposal_groups"}',
  '9-59/15 * * * *')
on conflict (slug) do nothing;

select cron.schedule('review_tag_proposal_groups', '9-59/15 * * * *',
  $c$set statement_timeout='45s'; select api_private.retire_tag_proposal_groups(100,false);$c$);

do $verify$
declare v_left int; v_held int; v_bad int;
begin
  -- P1 nothing in the four groups is still pending, apart from held rows.
  select count(*), count(*) filter (where ts.reviewed_by is not null or ts.reviewed_at is not null
      or ts.metadata ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
    into v_left, v_held
  from public.tag_suggestions ts
  where ts.source = 'entity-tag-rules-v1' and ts.status = 'pending' and api_private.tag_proposal_group(ts) is not null;
  if v_left > v_held + 5 then  -- 5: rows a running review job held this instant
    raise exception 'P1: % proposals in the four groups still pending (% held)', v_left, v_held;
  end if;

  -- P2 no record's tags changed.
  select count(*) into v_bad from _tpg_tags b
  left join (select entity_id, tag_id, count(*) n from public.unified_tag_assignments group by 1, 2) a
    on a.entity_id = b.entity_id and a.tag_id = b.tag_id
  where a.n is distinct from b.n;
  if v_bad <> 0 then raise exception 'P2: % entity/tag assignment counts changed', v_bad; end if;

  -- P3 every resolution is audited, and the rejected group is the only rejection.
  select count(*) into v_bad from public.tag_suggestions ts
  where ts.metadata#>>'{review_resolution,policy}' like 'tag_proposal_group:v1:%'
    and not exists (select 1 from public.admin_review_repairs r where r.entity_type = 'tag_suggestion' and r.entity_id = ts.id
                    and r.reason = ts.metadata#>>'{review_resolution,policy}');
  if v_bad <> 0 then raise exception 'P3: % resolutions without an audit row', v_bad; end if;
  if exists (select 1 from public.tag_suggestions where metadata#>>'{review_resolution,policy}' like 'tag_proposal_group:v1:%'
             and (status = 'rejected') <> (metadata#>>'{review_resolution,policy}' = 'tag_proposal_group:v1:wrong_facet')) then
    raise exception 'P3: status does not match group';
  end if;

  -- P4 a sensitive or adult tag is never in a group.
  if exists (select 1 from public.tag_suggestions ts join public.unified_tags t on t.id = ts.tag_id
             where ts.metadata#>>'{review_resolution,policy}' like 'tag_proposal_group:v1:%' and (t.is_sensitive or t.is_adult)) then
    raise exception 'P4: a sensitive or adult tag proposal was resolved';
  end if;

  -- P5 the recurring job exists and matches its registry row.
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'review_tag_proposal_groups' and a.enabled and j.active and j.schedule = a.schedule) then
    raise exception 'P5: recurring job missing or out of step with its registry row';
  end if;
end $verify$;
