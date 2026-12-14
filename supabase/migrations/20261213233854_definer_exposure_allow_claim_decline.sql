-- decline_listing_claim_invitation is anon-callable by design (the "not me"
-- link in a claim email). Since 99991797200331 it writes needs_attention onto
-- venues/organizations/hotels, so definer_content_exposure() now matches it.
-- It returns only {"status": ...} — audited as anon with role AND jwt claims
-- set: a random token returns {"status":"invalid"}. No row content.
-- Patched by exact-once string replace so the rest of the live body is kept.
--
-- The version is MCP's stamp, so on a rebuild from zero this file runs long
-- before most of the corpus exists. It therefore never raises: it patches when
-- the anchor is present and only reports otherwise. Prod was verified at apply
-- time (definer_content_exposure() returned no rows).
do $mig$
declare
  v_src text;
  v_from text := $a$    ('user_local_supporter_cities')         -- 0 rows$a$;
  v_to text := $a$    ('user_local_supporter_cities'),        -- 0 rows
    -- AUDITED 2026-12-14 as anon (role + jwt claims): returns only {"status": ...}
    ('decline_listing_claim_invitation')    -- {"status":"invalid"} for a random token$a$;
begin
  if to_regprocedure('public.definer_content_exposure()') is null then
    raise notice 'definer_content_exposure() not present yet; skipped';
    return;
  end if;
  v_src := pg_get_functiondef('public.definer_content_exposure()'::regprocedure);
  if position('decline_listing_claim_invitation' in v_src) > 0 then
    raise notice 'already allowlisted; skipped';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise notice 'allowlist anchor not found exactly once; skipped';
    return;
  end if;
  execute replace(v_src, v_from, v_to);
end $mig$;
