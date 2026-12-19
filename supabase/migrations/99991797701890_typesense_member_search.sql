-- Signed-in members search gated content through Typesense.
--
-- Gated rows (venues/events/organisations in criminalising countries) were
-- kept out of the public Typesense collection, so members had to stay on the
-- slower Postgres search. This lets them into the collection, marked
-- `safety_gated: true`, behind a switch that is OFF here:
--
--   1. Every synced document now carries `safety_gated`.
--   2. Gated rows are emitted only while api_private.typesense_settings
--      .include_gated is true. Until then claim behaves exactly as before
--      (gated rows sync as deletes).
--   3. public.typesense_set_include_gated(bool) flips the switch and requeues
--      every gated doc, so they are added (on) or removed (off).
--
-- Turn it on ONLY after the search worker filters anonymous Typesense
-- searches (TYPESENSE_GATED_FIELD=1, `safety_gated:!=true`). Hits are
-- re-checked against search_documents for anonymous callers either way, so a
-- wrong order would leak counts, not records. Order and the operator script:
-- workers/search-proxy/README.md, "Members on Typesense".
--
-- The semantic (vector) collection is unchanged and still excludes gated rows.

create table if not exists api_private.typesense_settings (
  id boolean primary key default true check (id),
  include_gated boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into api_private.typesense_settings (id) values (true) on conflict (id) do nothing;
revoke all on api_private.typesense_settings from public, anon, authenticated;

create or replace function api_private.typesense_include_gated()
returns boolean
language sql
stable
set search_path = pg_catalog
as $function$
  select coalesce((select include_gated from api_private.typesense_settings where id), false);
$function$;
revoke all on function api_private.typesense_include_gated() from public, anon, authenticated;

do $patch$
declare
  v_src text;
  v_new text;
begin
  v_src := pg_get_functiondef('public.claim_typesense_search_changes()'::regprocedure);

  v_new := replace(v_src,
    'and d.safety_gated is false and d.closed_at is null',
    'and (d.safety_gated is false or api_private.typesense_include_gated()) and d.closed_at is null');
  if v_new = v_src then
    raise exception 'claim_typesense_search_changes: safety_gated predicate not found';
  end if;

  v_src := v_new;
  v_new := replace(v_src,
    '''is_featured'', d.is_featured,',
    '''is_featured'', d.is_featured, ''safety_gated'', d.safety_gated,');
  if v_new = v_src then
    raise exception 'claim_typesense_search_changes: is_featured key not found';
  end if;
  execute v_new;
end
$patch$;

create or replace function public.typesense_set_include_gated(p_include boolean)
returns int
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_queued int;
begin
  update api_private.typesense_settings set include_gated = p_include, updated_at = now() where id;
  -- Requeue every gated doc: claim now emits it (on) or returns null so the
  -- sync deletes it (off).
  insert into public.typesense_search_changes(doc_id)
  select d.doc_id from public.search_documents d
  where d.safety_gated and d.entity_type <> 'probe' and d.doc_id ~ '^[a-z_]+:[a-f0-9-]{36}$'
  on conflict (doc_id) do update
    set revision = excluded.revision, attempts = 0, last_error = null, quarantined_at = null;
  get diagnostics v_queued = row_count;
  return v_queued;
end
$function$;
revoke all on function public.typesense_set_include_gated(boolean) from public, anon, authenticated;
grant execute on function public.typesense_set_include_gated(boolean) to service_role;

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('public.claim_typesense_search_changes()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('api_private.typesense_include_gated()' in v_src) = 0 then
    raise exception 'claim does not consult the include_gated switch';
  end if;
  if position('''safety_gated'', d.safety_gated' in v_src) = 0 then
    raise exception 'claim does not emit safety_gated';
  end if;
  if position('quarantined_at is null' in v_src) = 0 then
    raise exception 'claim lost the quarantine predicate';
  end if;
  -- Shipped OFF: turning gated rows on is an operator step after the worker filters them.
  if api_private.typesense_include_gated() then
    raise exception 'include_gated must ship off';
  end if;
  if has_function_privilege('anon', 'public.typesense_set_include_gated(boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.typesense_set_include_gated(boolean)', 'execute') then
    raise exception 'typesense_set_include_gated is callable by anon/authenticated';
  end if;
end
$verify$;
