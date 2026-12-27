-- A stale save must answer at once.
--
-- These functions reported "someone else changed this" as SQLSTATE 40001. PostgREST treats 40001
-- as a serialization failure and runs the whole transaction again, without a limit. The answer is
-- always the same, so the call never returned: the review page stayed on "Saving…" until the
-- gateway gave up after 125 seconds (HTTP 504), and the retries kept a database connection busy
-- for hours afterwards. On 2026-12-27 that was more than 50,000 failed attempts in 14 hours.
--
-- PT409 is PostgREST's way to raise HTTP 409. It is not retried and the message reaches the caller.
-- Edge functions accept both codes, so the order of deployment does not matter.

do $patch$
declare
  f record;
  v_def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'api_private') and p.prokind in ('f', 'p')
      and p.prosrc ~* 'errcode\s*=\s*''(40001|serialization_failure)'''
  loop
    v_def := regexp_replace(pg_get_functiondef(f.oid),
      '(errcode\s*=\s*)''(40001|serialization_failure)''', '\1''PT409''', 'gi');
    execute v_def;
  end loop;

  -- Batch functions that catch a stale row and carry on must catch the new code too.
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'api_private') and p.prokind in ('f', 'p')
      and p.prosrc ~* '\mserialization_failure\M' and p.prosrc !~* 'sqlstate ''PT409'''
  loop
    v_def := regexp_replace(pg_get_functiondef(f.oid),
      '\mserialization_failure\M', 'serialization_failure or sqlstate ''PT409''', 'gi');
    execute v_def;
  end loop;
end $patch$;

-- Is this case still waiting for a decision? Asked before saving and while a case is open, against
-- the source row itself: the case list is a copy and lags behind an automatic decision.
-- `open` is null when the source cannot be checked here; the save then decides.
create or replace function api_private.get_admin_review_status(
  p_queue_type text, p_item_id uuid, p_case_id uuid default null, p_fingerprint text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  c public.admin_review_cases;
  v_details jsonb;
  v_open boolean;
  v_changed boolean := false;
  v_ids uuid[] := array[p_item_id];
  v_by text;
begin
  if auth.uid() is null
    or not coalesce(public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]), false) then
    raise exception 'Staff access required' using errcode = '42501';
  end if;

  if p_case_id is not null then
    select * into c from public.admin_review_cases where id = p_case_id;
    if not found then
      v_open := false;
    else
      if not public.review_case_can_read(c.required_role)
        or not public.review_case_sources_authorized(c.members) then
        raise exception 'Case is unavailable' using errcode = '42501';
      end if;
      v_open := c.active and exists (
        select 1 from jsonb_array_elements(c.members) m
        where public.admin_review_item(m->>'queue_type', (m->>'id')::uuid) is not null);
      v_changed := p_fingerprint is not null and c.fingerprint is distinct from p_fingerprint;
      select array_agg((m->>'id')::uuid) || c.id into v_ids from jsonb_array_elements(c.members) m;
    end if;
  elsif p_queue_type = 'review-group' then
    v_details := api_private.get_admin_review_group_details(p_item_id);
    v_open := v_details is not null;
    v_changed := v_open and p_fingerprint is not null and v_details->>'fingerprint' is distinct from p_fingerprint;
  elsif exists (select 1 from public.admin_review_sources where queue_key = p_queue_type and active) then
    v_open := api_private.get_admin_review_item(p_queue_type, p_item_id) is not null;
  end if;

  if v_open is false then
    select d.actor_kind into v_by from public.admin_review_decisions d
    where d.item_id = any(v_ids) and d.decided_at > now() - interval '2 days'
    order by d.decided_at desc limit 1;
    if v_by is null and exists (
      select 1 from public.admin_review_repairs r
      where r.created_at > now() - interval '2 days' and r.entity_id = any(v_ids)) then
      v_by := 'automation';
    end if;
  end if;
  return jsonb_build_object('open', v_open, 'changed', v_changed, 'decided_by', v_by);
end $function$;

create or replace function public.get_admin_review_status(
  p_queue_type text, p_item_id uuid, p_case_id uuid default null, p_fingerprint text default null)
returns jsonb language sql stable set search_path to ''
as $function$select api_private.get_admin_review_status($1, $2, $3, $4)$function$;

revoke all on function api_private.get_admin_review_status(text, uuid, uuid, text) from public, anon;
revoke all on function public.get_admin_review_status(text, uuid, uuid, text) from public, anon;
grant execute on function api_private.get_admin_review_status(text, uuid, uuid, text) to authenticated, service_role;
grant execute on function public.get_admin_review_status(text, uuid, uuid, text) to authenticated, service_role;

do $verify$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'api_private')
      and p.prosrc ~* 'errcode\s*=\s*''(40001|serialization_failure)''') then
    raise exception 'A function still answers a stale save with 40001';
  end if;
  if has_function_privilege('anon', 'public.get_admin_review_status(text,uuid,uuid,text)', 'execute') then
    raise exception 'get_admin_review_status must not be callable by anon';
  end if;
end $verify$;
notify pgrst, 'reload schema';
