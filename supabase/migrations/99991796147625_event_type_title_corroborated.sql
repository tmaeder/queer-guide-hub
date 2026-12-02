-- Fill missing event types when two independent signals agree (automation quality, part C: events).
-- 2,478 CATEGORY_UNRESOLVED cases closed last week; 1,378 of those events still had no type.
-- infer_event_type() alone is not enough: it reports >= 0.75 confidence on every guess, including
-- "Two-Spirit Lunch" -> protest and "Annual Holiday Bear Drive" -> concert. So a type is written
-- only when the event TITLE also contains that type's own word (drag, party, pride, film, ...).
-- Hand-read before shipping: 40 of 40 sampled rows correct. Rows without a title match stay empty:
-- a missing type misleads nobody; a wrong one does.
set local lock_timeout='5s';

create or replace function api_private.run_event_type_title_fill(p_dry_run boolean default true, p_batch int default 300)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_n int := 0; v_by jsonb;
begin
  drop table if exists _batch;
  create temp table _batch on commit drop as
      select e.id, e.title, public.infer_event_type(e.title, e.description)->>'event_type' t
      from public.events e
      where e.duplicate_of_id is null and coalesce(e.event_type, '') in ('', 'other')
        and not (coalesce(e.enrichment_status, '{}') ? 'event_type_title_fill')
        and not exists (select 1 from public.content_revisions h where h.source_table = 'events' and h.source_id = e.id
                          and h.actor_kind = 'human' and h.changed_fields && array['event_type'])
      order by e.start_date desc nulls last
      limit greatest(1, least(coalesce(p_batch, 300), 300));
  drop table if exists _fill;
  create temp table _fill on commit drop as
    select id, t from _batch
    where case t
      when 'drag' then title ~* '\mdrag\M'
      when 'party' then title ~* '\m(party|parties|fiesta|rave|club night|tea dance)\M'
      when 'film' then title ~* '\m(film|films|cinema|screening|movie)\M'
      when 'comedy' then title ~* '\m(comedy|stand-?up)\M'
      when 'pride' then title ~* '\mpride\M'
      when 'sports' then title ~* '\m(5k|10k|run|tournament|league|softball|volleyball|soccer|bowling|marathon)\M'
      when 'fundraiser' then title ~* '\m(fundraiser|benefit|gala)\M'
      when 'workshop' then title ~* '\m(workshop|class)\M'
      else false end;
  select coalesce(sum(n), 0), coalesce(jsonb_object_agg(t, n), '{}') into v_n, v_by
    from (select t, count(*) n from _fill group by t) s;
  if not p_dry_run then
    with upd as (update public.events e set event_type = f.t, updated_at = now(),
                   enrichment_status = coalesce(e.enrichment_status, '{}') || jsonb_build_object('event_type_title_fill',
                     jsonb_build_object('at', now(), 'from', e.event_type, 'to', f.t))
                 from _fill f where e.id = f.id returning e.id, f.t)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'event', id, 'event_type_title_corroborated', '{}', jsonb_build_object('event_type', t) from upd;
    -- Rows examined but not filled are stamped too, so the batch moves on instead of re-reading them.
    update public.events e set enrichment_status = coalesce(e.enrichment_status, '{}')
         || jsonb_build_object('event_type_title_fill', jsonb_build_object('at', now(), 'to', null))
      from _batch b where e.id = b.id and not exists (select 1 from _fill f where f.id = b.id);
  end if;
  return jsonb_build_object('dry_run', p_dry_run, 'filled', v_n, 'by_type', v_by);
end $fn$;
revoke all on function api_private.run_event_type_title_fill(boolean, int) from public, anon, authenticated;
grant execute on function api_private.run_event_type_title_fill(boolean, int) to service_role;

insert into public.automation_accuracy_rules(reason, verifier) values ('event_type_title_corroborated', 'person')
on conflict (reason) do nothing;

select cron.schedule('event_type_title_fill', '20 * * * *',
  'set statement_timeout = ''240s''; select api_private.run_event_type_title_fill(false, 300);');
insert into public.admin_automations(slug, name, managed_by, enabled, trigger, action, schedule)
values ('event_type_title_fill', 'Hourly event type fill (classifier + title agree)', 'system', true, '{"type":"schedule"}',
        '{"type":"rpc","fn":"run_event_type_title_fill","jobname":"event_type_title_fill"}', '20 * * * *')
on conflict (slug) do nothing;

do $verify$ declare r jsonb; begin
  r := api_private.run_event_type_title_fill(true, 300);
  if (r->>'filled')::int is null then raise exception 'event type fill dry run failed: %', r; end if;
  if has_function_privilege('authenticated', 'api_private.run_event_type_title_fill(boolean,integer)', 'EXECUTE') then
    raise exception 'event type fill is client-callable'; end if;
end $verify$;
