-- Venue photos from Wikimedia Commons: scheduled, and applied without a human
-- when they pass every check (2026-12-23).
--
-- venue-imagery has two tiers. The website tier (the venue's own og:image) runs
-- hourly and stays review-gated: 363 of 1,052 decided proposals were rejected.
-- The commons tier was never scheduled. A Commons file is licensed, within 150 m
-- of the venue, names the venue in its title, passes the venue image guard and
-- the person detector, so it is applied directly through the same apply path a
-- reviewer uses (review row approved with reviewer_id NULL and a note saying so).
--
-- auto_apply_media_review() only accepts review rows the commons tier wrote
-- (model 'venue-imagery:commons', field cover_photo) and leaves a row open when
-- the destination is risk-blocked, exactly as a human approval would require
-- confirmation.

create or replace function public.auto_apply_media_review(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare r public.entity_review_queue%rowtype; reg public.review_field_registry%rowtype;
begin
  select * into r from public.entity_review_queue where id = p_id and status = 'open' for update;
  if not found then return jsonb_build_object('applied', false, 'why', 'not_open'); end if;
  if r.field <> 'cover_photo' or r.model is distinct from 'venue-imagery:commons' then
    return jsonb_build_object('applied', false, 'why', 'not_auto_source');
  end if;
  select * into reg from public.review_field_registry where entity_type = r.entity_type and field = r.field and active;
  if not found then return jsonb_build_object('applied', false, 'why', 'unsupported_field'); end if;
  if public._review_risk_blocked(r.entity_type, r.field, r.entity_id) then
    return jsonb_build_object('applied', false, 'why', 'risk_blocked');
  end if;

  perform public._apply_review_value(reg, r.entity_id, r.proposed_value);
  perform public._review_write_provenance(r.entity_type, r.entity_id, r.field, r.proposed_value, r.confidence, r.citations);
  update public.entity_review_queue
     set status = 'approved', reviewer_id = null, reviewed_at = now(),
         reviewer_note = 'auto: Wikimedia Commons, licensed, within 150 m, title names the venue, no people'
   where id = p_id;
  perform public._review_write_audit(r.entity_type, r.entity_id, r.field, r.proposed_value,
            r.confidence, 'auto_commit', 'derived', jsonb_build_object('model', r.model));
  return jsonb_build_object('applied', true);
end
$$;
revoke all on function public.auto_apply_media_review(uuid) from public, anon, authenticated;
grant execute on function public.auto_apply_media_review(uuid) to service_role;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Venue photos from Wikimedia Commons', 'venue_imagery_commons',
  jsonb_build_object(
    'type', 'cron',
    'command', 'select public.job_enqueue_automation(''venue_imagery_commons'')',
    'jobname', 'venue_imagery_commons',
    'job', jsonb_build_object(
      'kind', 'invoke_function',
      'function', 'venue-imagery',
      'body', jsonb_build_object('tier', 'commons', 'batch_size', 40),
      'timeout_ms', 250000)),
  true, '{"type":"schedule"}'::jsonb, '7 * * * *', '[]'::jsonb, 'system',
  'Hourly: a licensed Wikimedia Commons photo within 150 m whose title names the venue, with no people, becomes the venue photo.',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'venue_imagery_commons') then
    perform cron.schedule('venue_imagery_commons', '7 * * * *',
      $cmd$select public.job_enqueue_automation('venue_imagery_commons')$cmd$);
  end if;
end
$cron$;

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'venue_imagery_commons' and active) then
    raise exception 'venue imagery commons: no active cron';
  end if;
  if has_function_privilege('anon', 'public.auto_apply_media_review(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.auto_apply_media_review(uuid)', 'execute') then
    raise exception 'auto_apply_media_review: reachable by a client role';
  end if;
end
$verify$;
