-- Group completion and case reconciliation both ask for each just-decided
-- item. triage_src_tags only exposes pending suggestions. Check the primary
-- key first so resolved rows never require planning the full evidence query.
create or replace function public.admin_review_item(p_queue text,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_view name; v_item jsonb;
begin
 select view_name into v_view from public.admin_review_sources where queue_key=p_queue and active;
 if v_view is null then return null; end if;
 if p_queue='tags' and v_view='triage_src_tags' then
  if not exists(select 1 from public.tag_suggestions where id=p_id and status='pending') then
   return null;
  end if;
 end if;
 execute format('select to_jsonb(u) from public.%I u where id=$1',v_view) into v_item using p_id;
 return v_item;
end $$;
revoke all on function public.admin_review_item(text,uuid) from public,anon,authenticated;
