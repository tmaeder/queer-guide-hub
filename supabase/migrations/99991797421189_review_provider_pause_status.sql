-- Report a safe operational reason; never expose provider response bodies.
create function api_private.jev_review_pause_reason() returns jsonb
language sql stable set search_path='' as $fn$
 select case when a.enabled then null
  when a.lifecycle_state is distinct from 'auto_paused' or coalesce(a.consecutive_failures,0)<3
   then jsonb_build_object('code','manual_pause')
  when failure.reason='Jev HTTP 402' then jsonb_build_object('code','provider_payment_required')
  else jsonb_build_object('code','automatic_failure') end
 from public.admin_automations a
 left join lateral(
  select recent.summary->>'reason' reason from(
   select r.status,r.summary,r.started_at,r.id from public.admin_automation_runs r
   where r.automation_slug='review_jev' order by r.started_at desc,r.id desc limit 3
  ) recent where recent.status='error' and recent.summary->>'reason' is not null
   and recent.summary->>'reason'<>'consecutive_failures >= 3'
  order by recent.started_at desc,recent.id desc limit 1
 ) failure on not a.enabled and a.lifecycle_state='auto_paused'
 where a.slug='review_jev'
$fn$;
revoke all on function api_private.jev_review_pause_reason() from public,anon,authenticated,service_role;
create function public.get_jev_review_health(p_case_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
begin
 if not public.has_role_jwt('admin'::public.app_role) then raise exception 'Admin required' using errcode='42501';end if;
 return jsonb_build_object('enabled',(select enabled from public.admin_automations where slug='review_jev'),
  'pause_reason',api_private.jev_review_pause_reason(),
  'jobs',case when p_case_id is null then '[]'::jsonb else (
   select coalesce(jsonb_agg(to_jsonb(j)),'[]') from public.admin_review_automation_jobs j
   join public.admin_review_cases c on c.id=j.case_id where j.case_id=p_case_id
    and(j.status='applied' or c.active and c.fingerprint=j.fingerprint)
  ) end);
end $fn$;
revoke all on function public.get_jev_review_health(uuid) from public,anon,service_role;
grant execute on function public.get_jev_review_health(uuid) to authenticated;
do $status$
declare original text;clean text;anchor text:='return jsonb_build_object(''enabled'',';
begin
 original:=pg_get_functiondef('public.get_jev_review_status(uuid)'::regprocedure);
 clean:=regexp_replace(regexp_replace(original,'/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
 then raise exception 'Review status contract changed';end if;
 execute replace(original,anchor,'return jsonb_build_object(''pause_reason'',api_private.jev_review_pause_reason()) || jsonb_build_object(''enabled'',');
end $status$;
