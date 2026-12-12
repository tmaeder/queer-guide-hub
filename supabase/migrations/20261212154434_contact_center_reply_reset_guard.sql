-- Missing delivery record is ambiguous: preserve request identity until failure is confirmed.
create or replace function public.contact_center_draft_reset(p_ticket uuid,p_request uuid,p_new_request uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 if p_new_request is null or not exists(select 1 from public.staff_message_replies r join public.email_outbox o on o.id=r.outbox_id where r.id=p_request and r.sender_id=(select auth.uid()) and o.status in ('failed','bounced','suppressed','complained')) then raise exception 'Saved reply may still be delivered. Check delivery history before creating another reply.'; end if;
 update public.contact_center_drafts set request_id=p_new_request,locked=false,updated_at=now() where ticket_id=p_ticket and user_id=(select auth.uid()) and request_id=p_request;
 if not found then raise exception 'Draft changed. Reload before editing.'; end if;
end $$;
revoke all on function public.contact_center_draft_reset(uuid,uuid,uuid) from public,anon;
grant execute on function public.contact_center_draft_reset(uuid,uuid,uuid) to authenticated;
