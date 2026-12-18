-- Editors can set, change and remove a glossary photo (2026-12-18).
--
-- Until now a tag photo could only arrive through the `tag-imagery` pipeline:
-- Wikidata P18 auto-publishes, Commons/Pexels/Unsplash candidates wait in the
-- "Glossary photos" inbox queue. There was no way for a person to replace a
-- wrong photo, fix its alt text or credit, remove it, or add one by hand. The
-- CMS tag editor had no image fields, and a plain PostgREST UPDATE could not
-- have written one anyway: `log_unified_tag_change()` refuses an undeclared
-- (`system:`) write to a `human_reviewed` tag, which is most of the glossary.
--
-- This file adds:
--   1. `editorial` to the image_source vocabulary of
--      `enforce_tag_image_contract`, for a photo an editor supplies (own,
--      commissioned or otherwise licensed work). The trigger still requires
--      https, licence, attribution, source and alt text, and still requires
--      `is_adult` for explicit imagery. The stock-on-adult rule stays scoped to
--      pexels/unsplash, so an editor who picks a stock source on an adult tag
--      is still refused.
--   2. `tag_image_admin_set(...)`: admin-only, attributed to the calling user,
--      writes the six image columns through the same trigger. Passing a NULL
--      url removes the photo, and stamps the pipeline's terminal
--      `tag_image.state = 'data_unavailable'` so `tag-imagery` does not put a
--      machine photo straight back on a page a person cleared.
--
-- The function is patched from pg_get_functiondef with exactly-once anchors,
-- not restated, so later edits to the rest of the trigger survive.

set local lock_timeout = '5s';

-- 1. Vocabulary ---------------------------------------------------------------

do $$
declare
  v_src  text := pg_get_functiondef('public.enforce_tag_image_contract()'::regprocedure);
  v_code text := regexp_replace(
    pg_get_functiondef('public.enforce_tag_image_contract()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  v_new  text;
  v_from text;
begin
  if position('''editorial''' in v_code) > 0 then
    raise notice 'enforce_tag_image_contract already knows editorial; skipping';
    return;
  end if;

  v_from := 'not in (''wikidata:p18'', ''wikimedia'', ''pexels'', ''unsplash'')';
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'image_source vocabulary anchor not found exactly once';
  end if;
  v_new := replace(v_src, v_from,
    'not in (''wikidata:p18'', ''wikimedia'', ''pexels'', ''unsplash'', ''editorial'')');

  v_from := '''pexels, unsplash'', new.image_source';
  if (length(v_new) - length(replace(v_new, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'image_source message anchor not found exactly once';
  end if;
  v_new := replace(v_new, v_from, '''pexels, unsplash, editorial'', new.image_source');

  execute v_new;
end $$;

-- 2. The editor RPC -----------------------------------------------------------

create or replace function public.tag_image_admin_set(
  p_tag_id      uuid,
  p_url         text,
  p_alt         text default null,
  p_source      text default null,
  p_license     text default null,
  p_attribution text default null,
  p_explicit    boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_old_url text;
  v_status  jsonb;
  v_url     text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if not coalesce(public.has_role_jwt('admin'), false) then
    raise exception 'only admins can edit glossary photos' using errcode = '42501';
  end if;

  -- Attributed to the person, so log_unified_tag_change() records who changed
  -- the photo and does not refuse a human_reviewed row.
  perform set_config('app.actor', 'user:' || coalesce(auth.uid()::text, 'unknown'), true);

  select image_url, coalesce(enrichment_status, '{}'::jsonb)
    into v_old_url, v_status
    from public.unified_tags
   where id = p_tag_id
   for update;

  if not found then
    raise exception 'tag % not found', p_tag_id using errcode = '22023';
  end if;

  if v_url is null then
    -- Removal. The contract trigger clears the credit columns with the URL.
    -- The terminal stamp keeps the acquisition pipeline from re-adding a
    -- machine photo; a person can still add one here at any time.
    update public.unified_tags
       set image_url = null,
           enrichment_status = v_status || jsonb_build_object(
             'tag_image', jsonb_build_object(
               'state', 'data_unavailable',
               'last_why', 'removed_by_editor',
               'last_at', now()))
     where id = p_tag_id;
  else
    update public.unified_tags
       set image_url         = v_url,
           image_alt         = nullif(btrim(coalesce(p_alt, '')), ''),
           image_source      = nullif(btrim(coalesce(p_source, '')), ''),
           image_license     = nullif(btrim(coalesce(p_license, '')), ''),
           image_attribution = nullif(btrim(coalesce(p_attribution, '')), ''),
           image_explicit    = coalesce(p_explicit, false),
           enrichment_status = v_status - 'tag_image'
     where id = p_tag_id;
  end if;

  -- A cover link describes the picture it was claimed for. When the picture
  -- changes or goes, the link would otherwise hold tag_cover_one_tag_uniq on an
  -- asset this page no longer shows.
  if v_url is distinct from v_old_url then
    delete from public.image_asset_links
     where entity_type = 'tag' and entity_id = p_tag_id and role = 'cover';
  end if;

  return (
    select jsonb_build_object(
      'image_url', image_url,
      'image_alt', image_alt,
      'image_source', image_source,
      'image_license', image_license,
      'image_attribution', image_attribution,
      'image_explicit', image_explicit)
      from public.unified_tags where id = p_tag_id);
end
$fn$;

comment on function public.tag_image_admin_set(uuid, text, text, text, text, text, boolean) is
  'Admin-only: set, change or remove a glossary photo. Writes through '
  'enforce_tag_image_contract (https, licence, attribution, source, alt). '
  'A NULL url removes the photo and stops tag-imagery from re-adding one.';

-- CREATE FUNCTION grants EXECUTE to PUBLIC; the revoke is what matters.
revoke all on function public.tag_image_admin_set(uuid, text, text, text, text, text, boolean) from public;
revoke all on function public.tag_image_admin_set(uuid, text, text, text, text, text, boolean) from anon;
grant execute on function public.tag_image_admin_set(uuid, text, text, text, text, text, boolean) to authenticated, service_role;

-- 3. Postconditions -----------------------------------------------------------

do $verify$
declare
  -- Comments stripped, so a comment naming a source cannot satisfy a check.
  v_src text := regexp_replace(
    pg_get_functiondef('public.enforce_tag_image_contract()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('''unsplash'', ''editorial'')' in v_src) = 0 then
    raise exception 'P1 failed: editorial is not in the image_source vocabulary';
  end if;
  if position('''wikidata:p18''' in v_src) = 0 or position('''pexels'', ''unsplash'')' in v_src) = 0 then
    raise exception 'P2 failed: the existing sources or the stock-on-adult rule went missing';
  end if;
  if has_function_privilege('anon', 'public.tag_image_admin_set(uuid,text,text,text,text,text,boolean)', 'EXECUTE') then
    raise exception 'P3 failed: anon can execute tag_image_admin_set';
  end if;
  if not exists (
    select 1 from pg_proc
     where oid = 'public.tag_image_admin_set(uuid,text,text,text,text,text,boolean)'::regprocedure
       and prosecdef
       and position('has_role_jwt(''admin'')' in prosrc) > 0
  ) then
    raise exception 'P4 failed: tag_image_admin_set is not a role-gated definer';
  end if;
end $verify$;
