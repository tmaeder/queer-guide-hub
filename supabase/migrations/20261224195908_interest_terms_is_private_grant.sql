-- Repair shim, applied live on 2026-12-24 via MCP apply_migration (this is the
-- version prod stamped). 99991798139914 added interest_terms.is_private, but
-- anon/authenticated hold COLUMN-level SELECT on interest_terms (category,
-- is_active, sort_order, tag_id) and interest_vocabulary() is SECURITY INVOKER,
-- so reading the new column raised 42501 and the "What are you into?" picker
-- rendered nothing on settings and onboarding.
--
-- This version sorts BEFORE 99991798139914, so on a rebuild from zero the
-- column does not exist yet: the grant is guarded here and repeated at the end
-- of 99991798139914. is_private is not sensitive: it marks vocabulary rows,
-- not anyone's picks.
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'interest_terms'
                and column_name = 'is_private') then
    grant select (is_private) on public.interest_terms to anon, authenticated;
  end if;
end $$;
