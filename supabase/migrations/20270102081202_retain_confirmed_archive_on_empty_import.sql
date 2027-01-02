-- Importers may replace the entire enrichment object. Keep the decision and
-- restoration snapshot when the import omits them. Explicit decisions still win.
create or replace function api_private.preserve_confirmed_nonvenue()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and current_user = 'service_role'
     and old.review_status = 'archived'
     and old.enrichment_status#>>'{nonvenue_candidate,status}' = 'confirmed'
     and coalesce(new.enrichment_status->'nonvenue_candidate', 'null'::jsonb) in ('null'::jsonb, '{}'::jsonb)
     and (coalesce(jsonb_typeof(new.enrichment_status), 'null') in ('object', 'null')) then
    new.enrichment_status := coalesce(nullif(new.enrichment_status, 'null'::jsonb), '{}'::jsonb)
      || jsonb_build_object('nonvenue_candidate', old.enrichment_status->'nonvenue_candidate');
  end if;
  if new.enrichment_status#>>'{nonvenue_candidate,status}' = 'confirmed' then
    new.review_status := 'archived';
    new.seo_indexable := false;
  end if;
  return new;
end $$;
revoke all on function api_private.preserve_confirmed_nonvenue() from public, anon, authenticated;
