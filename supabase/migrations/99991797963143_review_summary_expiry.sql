-- Load relief moved review_summary_cache to every ten minutes. Keep counts
-- available through the refresh transaction (45s budget plus scheduling jitter).
-- Decisions still recheck the live source and fingerprint.
create or replace function api_private.get_admin_review_grouped_summary()
returns jsonb language plpgsql stable security definer
set search_path=public, pg_temp set plan_cache_mode=force_custom_plan as $fn$
declare v_key text; v_cached jsonb;
begin
 v_key := api_private.review_summary_role_key();
 if v_key is not null then
  select result into v_cached from api_private.review_summary_cache
   where kind='grouped' and role_key=v_key and computed_at > now() - interval '11 minutes';
  if v_cached is not null then return v_cached; end if;
 end if;
 return api_private.compute_review_grouped_summary();
end $fn$;
