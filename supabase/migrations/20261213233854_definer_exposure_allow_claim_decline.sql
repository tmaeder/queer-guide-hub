-- decline_listing_claim_invitation is anon-callable by design (the "not me"
-- link in a claim email). Since 99991797200331 it writes needs_attention onto
-- venues/organizations/hotels, so definer_content_exposure() now matches it.
-- It returns only {"status": ...} — audited as anon with role AND jwt claims
-- set: a random token returns {"status":"invalid"}. No row content.
-- Patched by exact-once string replace so the rest of the live body is kept.
do $mig$
declare
  v_src text := pg_get_functiondef('public.definer_content_exposure()'::regprocedure);
  v_from text := $a$    ('user_local_supporter_cities')         -- 0 rows$a$;
  v_to text := $a$    ('user_local_supporter_cities'),        -- 0 rows
    -- AUDITED 2026-12-14 as anon (role + jwt claims): returns only {"status": ...}
    ('decline_listing_claim_invitation')    -- {"status":"invalid"} for a random token$a$;
begin
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'allowlist anchor not found exactly once';
  end if;
  execute replace(v_src, v_from, v_to);
  if exists (select 1 from public.definer_content_exposure()) then
    raise exception 'definer_content_exposure still reports: %',
      (select string_agg(function_name, ',') from public.definer_content_exposure());
  end if;
end $mig$;
