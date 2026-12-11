-- Authenticated venue writes call this pure normalizer from an invoker trigger.
-- No table access or definer privileges are granted.
grant execute on function public.canonicalize_contact_email(text) to authenticated;
