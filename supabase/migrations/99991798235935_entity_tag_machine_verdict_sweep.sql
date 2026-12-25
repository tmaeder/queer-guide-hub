-- A 15-minute sweep that decides open entity-tag proposals the machine verdict
-- (api_private.entity_tag_machine_verdict, 99991798199113) can decide.
--
-- WHY: the verdict is read when the proposal is queued, inside the venue's
-- BEFORE trigger. For a NEW refuge-restrooms toilet the venue row is written
-- first and its venue_sources row after it, in the same transaction, so at
-- queue time the verdict sees no source flags and returns null. Measured on
-- prod 2026-12-25: "Restroom 2" was created 17:45 UTC with unisex=false and
-- its gender-neutral proposal sat pending. The same order affects the 'apply'
-- side (unisex=true / accessible=true), so every new refuge toilet would land
-- in the human queue. The sweep runs the same disposition 99991798199113 ran
-- once: reject stores the proposal as rejected, apply puts the imported tag on
-- the venue through the tag writer (legacy mode) and closes the proposal.
-- Human-reviewed and held rows are never touched.

select set_config('app.actor', 'migration:99991798235935_entity_tag_machine_verdict_sweep', true);

create or replace function api_private.run_entity_tag_machine_verdicts(p_batch integer default 100)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  r record;
  v_applied integer := 0;
  v_rejected integer := 0;
  v_failed integer := 0;
  v_batch integer := greatest(1, least(coalesce(p_batch, 100), 300));
  v_prior text := coalesce(current_setting('app.entity_tag_mode', true), '');
begin
  perform public.assert_admin_or_internal();
  for r in
    select s.id, s.entity_type, s.entity_id, t.slug,
           api_private.entity_tag_machine_verdict(s.entity_type, s.entity_id, s.tag_id, s.metadata) verdict
      from public.tag_suggestions s
      join public.unified_tags t on t.id = s.tag_id
     where s.source = 'entity-tag-rules-v1' and s.status = 'pending' and s.reviewed_by is null
       and s.entity_type in ('venue', 'event')
       and not (coalesce(s.metadata, '{}') ?| array['manual_hold','manual_review_required','requires_confirm',
         'force_review','human_reviewed','governance_resolution','hard_blocker'])
     order by s.created_at, s.id
  loop
    continue when r.verdict is null;
    exit when v_applied + v_rejected + v_failed >= v_batch;
    begin
      if r.verdict = 'reject' then
        update public.tag_suggestions set status = 'rejected', reviewed_at = now(), reason = 'Contradicted by source',
          metadata = coalesce(metadata, '{}') || jsonb_build_object('review_resolution', jsonb_build_object(
            'policy', 'machine_tag_verdict:v1', 'verdict', 'reject', 'at', now(), 'human_reviewed', false))
         where id = r.id and status = 'pending';
        v_rejected := v_rejected + 1;
      elsif r.entity_type = 'venue' then
        perform set_config('app.entity_tag_mode', 'legacy', true);
        update public.venues set tags = array(select distinct x from unnest(coalesce(tags, '{}') || r.slug) x)
         where id = r.entity_id;
        perform set_config('app.entity_tag_mode', v_prior, true);
        if not exists (select 1 from public.venues where id = r.entity_id and r.slug = any(tags)) then
          raise exception 'tag writer did not keep %', r.slug;
        end if;
        update public.tag_suggestions set status = 'auto_approved', reviewed_at = now(),
          metadata = coalesce(metadata, '{}') || jsonb_build_object('review_resolution', jsonb_build_object(
            'policy', 'machine_tag_verdict:v1', 'verdict', 'apply', 'at', now(), 'human_reviewed', false))
         where id = r.id and status = 'pending';
        v_applied := v_applied + 1;
      end if;
    exception when others then
      perform set_config('app.entity_tag_mode', v_prior, true);
      v_failed := v_failed + 1;
    end;
  end loop;

  update public.admin_review_cases c set active = false, updated_at = now()
   where c.active and c.family = 'record' and c.item->>'queue_type' = 'tags'
     and case when jsonb_typeof(c.members) = 'array' then jsonb_array_length(c.members) = 1 else false end
     and exists (select 1 from public.tag_suggestions s where 'tags:' || s.id = c.case_key
       and s.status in ('rejected', 'auto_approved')
       and s.metadata#>>'{review_resolution,policy}' = 'machine_tag_verdict:v1');

  return jsonb_build_object('applied', v_applied, 'rejected', v_rejected, 'failed', v_failed);
end
$$;

create or replace function public.run_entity_tag_machine_verdicts(p_batch integer default 100)
returns jsonb
language sql
set search_path to ''
as $$ select api_private.run_entity_tag_machine_verdicts(p_batch) $$;

revoke all on function api_private.run_entity_tag_machine_verdicts(integer) from public, anon, authenticated;
revoke all on function public.run_entity_tag_machine_verdicts(integer) from public, anon, authenticated;
grant execute on function public.run_entity_tag_machine_verdicts(integer) to service_role;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Entity tag machine verdicts', 'entity_tag_machine_verdicts',
  jsonb_build_object('type', 'cron', 'command', 'SELECT public.run_entity_tag_machine_verdicts(100)', 'jobname', 'entity_tag_machine_verdicts'),
  true, '{"type":"schedule"}'::jsonb, '11-56/15 * * * *', '[]'::jsonb, 'system',
  'Every 15 min: decides open entity-tag proposals that api_private.entity_tag_machine_verdict can decide (refuge toilet flags, cruising category, kink excerpt matches). Catches proposals queued before the venue''s source row existed.',
  3
)
on conflict (slug) do nothing;

select cron.schedule('entity_tag_machine_verdicts', '11-56/15 * * * *', 'SELECT public.run_entity_tag_machine_verdicts(100)');

-- First pass now, so the postcondition checks the state the cron keeps.
select api_private.run_entity_tag_machine_verdicts(300);

do $verify$
declare v_bad integer;
begin
  select count(*) into v_bad from public.tag_suggestions s
   where s.source = 'entity-tag-rules-v1' and s.status = 'pending' and s.reviewed_by is null
     and s.entity_type in ('venue', 'event')
     and not (coalesce(s.metadata, '{}') ?| array['manual_hold','manual_review_required','requires_confirm',
       'force_review','human_reviewed','governance_resolution','hard_blocker'])
     and api_private.entity_tag_machine_verdict(s.entity_type, s.entity_id, s.tag_id, s.metadata) = 'reject';
  if v_bad <> 0 then raise exception 'P1 failed: % contradicted proposals still open', v_bad; end if;
  if not exists (select 1 from cron.job where jobname = 'entity_tag_machine_verdicts'
       and command like '%run_entity_tag_machine_verdicts%') then
    raise exception 'P2 failed: sweep cron is not scheduled';
  end if;
  if not exists (select 1 from public.admin_automations where slug = 'entity_tag_machine_verdicts' and enabled) then
    raise exception 'P3 failed: sweep has no enabled registry row';
  end if;
end
$verify$;
