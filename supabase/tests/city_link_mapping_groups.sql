-- Transactional full-directory integration test. Includes protected content and repeat runs.
begin;
set local statement_timeout='240s';
do $checks$
declare first_pass jsonb; second_pass jsonb;
begin
  first_pass:=api_private.reconcile_city_links();
  if first_pass ? 'busy' then raise exception 'Reconciliation already running'; end if;
  if exists (
    select from public.review_queue r join public.venues v on r.entity_id=v.id
    where r.review_type='city_link_corrected' and r.created_at>=transaction_timestamp()
      and (v.safety_gated or v.city_id::text is distinct from r.details->>'city_id'
        or v.state is distinct from r.details->>'state')
  ) then raise exception 'Unexpected protected or inconsistent edit'; end if;
  if exists (
    select from public.review_queue r left join public.admin_review_src_general_review src on src.id=r.id
    where r.review_type='city_link_conflict' and r.status='pending' and r.details ? 'member_count'
      and (src.id is null or src.subtitle not like '%shared mapping only%'
        or jsonb_array_length(r.details->'member_ids')<>(r.details->>'member_count')::int
        or (r.details->>'member_count')::int<2 or r.details ?| array['latitude','longitude','address'])
  ) then raise exception 'Invalid group presentation'; end if;
  if exists (
    select member from public.review_queue r,
      lateral jsonb_array_elements_text(coalesce(r.details->'member_ids',jsonb_build_array(r.entity_id))) member
    where r.review_type='city_link_conflict' and r.status='pending'
    group by coalesce(r.details->>'member_type',r.entity_type),member having count(*)>1
  ) then raise exception 'Duplicated review member'; end if;
  second_pass:=api_private.reconcile_city_links();
  if second_pass<>'{"closed":0,"queued":0,"relinked":0,"normalized":0}'::jsonb then
    raise exception 'Unexpected repeat changes %',second_pass;
  end if;
end
$checks$;
rollback;
