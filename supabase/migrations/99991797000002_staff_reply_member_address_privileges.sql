-- Only the service-role endpoint can call this function; verified account addresses live in auth.users.
-- Keep the explicit admin actor check and fixed search_path while resolving that private address.
alter function public.staff_reply_prepare(uuid,uuid,text,uuid,text) security definer;
revoke all on function public.staff_reply_prepare(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.staff_reply_prepare(uuid,uuid,text,uuid,text) to service_role;
