-- Editorial and medical sources get an editor.
--
-- The review inbox asks for a missing or wrong source to be corrected "in the
-- editor", but the tag editor only manages legal citations. A questionable
-- editorial source could therefore not be replaced, and its web address stayed
-- in the public reference list (get_tag_reference_links returns every one).
--
-- 1. tag_sources records which passages of the entry a source supports, and a
--    rejection. The review state is derived, not stored twice: verified_at set =
--    verified, rejected_at set = rejected, neither = pending.
-- 2. save_tag_source / review_tag_source / delete_tag_source. A passage must
--    stand in the saved entry. Changing what a source says or where it is
--    clears its review. Every change is logged with the account that made it.
-- 3. A rejected source leaves the public references and cannot support an entry.
--
-- Legal citations and clinical guidelines keep their own publication rules and
-- are refused here.

begin;
set local lock_timeout = '15s';

alter table public.tag_sources
  add column if not exists claim_passages text[] not null default '{}',
  add column if not exists rejected_at timestamptz,
  add column if not exists review_note text;
alter table public.tag_sources drop constraint if exists tag_sources_one_review_state;
alter table public.tag_sources add constraint tag_sources_one_review_state
  check (verified_at is null or rejected_at is null);

comment on column public.tag_sources.claim_passages is
  'Sentences of the entry this source supports, as they stood when it was saved.';
comment on column public.tag_sources.review_note is
  'Staff only. Written for editorial sources, which are never is_public, so anon cannot read it.';

create table if not exists public.tag_source_log (
  id bigint generated always as identity primary key,
  source_id uuid not null,
  tag_id uuid not null,
  action text not null check (action in ('create', 'update', 'verified', 'rejected', 'pending', 'delete')),
  before_data jsonb,
  after_data jsonb,
  actor uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists tag_source_log_tag_idx on public.tag_source_log (tag_id, id desc);
alter table public.tag_source_log enable row level security;
revoke all on public.tag_source_log from public, anon, authenticated;
grant select on public.tag_source_log to authenticated;
grant all on public.tag_source_log to service_role;
drop policy if exists tag_source_log_staff_read on public.tag_source_log;
create policy tag_source_log_staff_read on public.tag_source_log for select to authenticated
  using (api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]));

-- A review covers one address, one claim and one set of passages.
create or replace function api_private.reset_changed_source_review()
returns trigger language plpgsql set search_path to '' as $function$
begin
  if (new.source_url, new.claim_summary, new.claim_passages, new.official_title, new.adopted_year)
       is distinct from (old.source_url, old.claim_summary, old.claim_passages, old.official_title, old.adopted_year)
     and new.verified_at is not distinct from old.verified_at
     and new.rejected_at is not distinct from old.rejected_at then
    new.verified_at := null;
    new.rejected_at := null;
    new.review_note := null;
  end if;
  return new;
end;
$function$;
drop trigger if exists tag_sources_reset_review on public.tag_sources;
create trigger tag_sources_reset_review before update on public.tag_sources
  for each row when (new.source_type like 'editorial%')
  execute function api_private.reset_changed_source_review();

-- Entry text without markup and whitespace, so a sentence is found across tags.
create or replace function api_private.tag_text_key(p_text text, p_html boolean)
returns text language sql immutable set search_path to '' as $function$
  select replace(regexp_replace(case when p_html then
    replace(replace(replace(replace(replace(replace(replace(replace(
      regexp_replace(coalesce(p_text, ''), '</?[a-zA-Z][^>]*>', '', 'g'),
      '&nbsp;', ' '), '&quot;', '"'), '&#39;', ''''), '&#x27;', ''''), '&apos;', ''''), '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
    else coalesce(p_text, '') end, '\s+', '', 'g'), chr(160), '')
$function$;

-- The first passage that no longer stands in the saved entry, or null.
create or replace function api_private.missing_tag_passage(p_tag_id uuid, p_passages text[])
returns text language sql stable security definer set search_path to '' as $function$
  select p from public.unified_tags t, unnest(p_passages) p
  where t.id = p_tag_id and not exists (
    select 1 from unnest(array[t.short_description, t.description, t.long_description]) e
    where position(api_private.tag_text_key(p, false) in api_private.tag_text_key(e, true)) > 0)
  limit 1
$function$;

create or replace function api_private.assert_source_editor()
returns void language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null
     or not api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]) then
    raise exception 'Editing sources requires a signed-in staff account' using errcode = '42501';
  end if;
end;
$function$;

create or replace function api_private.save_tag_source(p_tag_id uuid, p_source_id uuid, p_source jsonb)
returns uuid language plpgsql security definer set search_path to '' as $function$
declare
  t public.unified_tags;
  old_row public.tag_sources;
  new_row public.tag_sources;
  v_url text := btrim(coalesce(p_source->>'source_url', ''));
  v_claim text := btrim(coalesce(p_source->>'claim_summary', ''));
  v_title text := nullif(btrim(p_source->>'official_title'), '');
  v_year smallint := nullif(btrim(p_source->>'adopted_year'), '')::smallint;
  v_type text := coalesce(nullif(p_source->>'source_type', ''), 'editorial');
  v_passages text[] := array(select distinct btrim(x)
    from jsonb_array_elements_text(coalesce(p_source->'claim_passages', '[]'::jsonb)) x where btrim(x) <> '');
  v_bad text;
begin
  perform api_private.assert_source_editor();
  select * into t from public.unified_tags where id = p_tag_id for update;
  if not found then raise exception 'Tag not found'; end if;

  if p_source_id is not null then
    select * into old_row from public.tag_sources where id = p_source_id and tag_id = p_tag_id for update;
    if not found then raise exception 'This source no longer exists. Reload the entry.' using errcode = 'PT409'; end if;
    if old_row.source_type not like 'editorial%' then
      raise exception 'Only editorial and medical sources can be edited here';
    end if;
  elsif v_type not in ('editorial', 'editorial:medical') then
    raise exception 'Unknown source type: %', v_type;
  end if;

  if v_url !~* '^https?://[^\s/]+\.[^\s]+$' then
    raise exception 'Enter the full web address, starting with https://';
  end if;
  if v_claim = '' then raise exception 'State what the source says'; end if;
  if length(v_claim) > 1000 then raise exception 'Keep the summary under 1000 characters'; end if;
  if v_year not between 1700 and 2100 then raise exception 'Check the year'; end if;
  if exists (select 1 from public.tag_sources s where s.tag_id = p_tag_id and s.source_url = v_url
      and s.source_type like 'editorial%' and s.id is distinct from p_source_id) then
    raise exception 'This web address is already a source of this entry. Edit that source instead.';
  end if;

  if cardinality(v_passages) = 0 and api_private.tag_text_key(
      concat(t.short_description, t.description, t.long_description), true) <> '' then
    raise exception 'Select the passages of the entry this source supports';
  end if;
  v_bad := api_private.missing_tag_passage(p_tag_id, v_passages);
  if v_bad is not null then
    raise exception 'This passage is not in the saved entry: "%". Save the text first, then select it again.', left(v_bad, 120);
  end if;

  if p_source_id is null then
    insert into public.tag_sources (tag_id, source_type, source_url, claim_summary, claim_passages,
      official_title, adopted_year, is_public)
    values (p_tag_id, v_type, v_url, v_claim, v_passages, v_title, v_year, false) returning * into new_row;
  else
    update public.tag_sources set source_url = v_url, claim_summary = v_claim, claim_passages = v_passages,
      official_title = v_title, adopted_year = v_year
    where id = p_source_id returning * into new_row;
  end if;
  insert into public.tag_source_log (source_id, tag_id, action, before_data, after_data, actor)
  values (new_row.id, p_tag_id, case when p_source_id is null then 'create' else 'update' end,
    case when p_source_id is null then null else to_jsonb(old_row) end, to_jsonb(new_row), auth.uid());
  return new_row.id;
end;
$function$;

create or replace function api_private.review_tag_source(p_source_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  old_row public.tag_sources;
  new_row public.tag_sources;
  v_note text := nullif(btrim(p_note), '');
begin
  perform api_private.assert_source_editor();
  if p_status is null or p_status not in ('verified', 'rejected', 'pending') then
    raise exception 'Unknown review status: %', p_status;
  end if;
  select * into old_row from public.tag_sources where id = p_source_id for update;
  if not found then raise exception 'This source no longer exists. Reload the entry.' using errcode = 'PT409'; end if;
  if old_row.source_type not like 'editorial%' then
    raise exception 'Only editorial and medical sources are reviewed here';
  end if;
  if p_status = 'rejected' and v_note is null then
    raise exception 'Say why this source is rejected';
  end if;
  if p_status = 'verified' and (cardinality(old_row.claim_passages) = 0
      or api_private.missing_tag_passage(old_row.tag_id, old_row.claim_passages) is not null) then
    raise exception 'Assign the source to passages of the current entry before marking it as checked';
  end if;
  update public.tag_sources set verified_at = null, review_note = v_note,
    rejected_at = case when p_status = 'rejected' then now() end
  where id = p_source_id;
  if p_status = 'verified' then
    -- One implementation of "a person checked this source", shared with the inbox.
    perform api_private.review_tag_sources(old_row.tag_id, array[p_source_id], v_note);
  end if;
  select * into new_row from public.tag_sources where id = p_source_id;
  insert into public.tag_source_log (source_id, tag_id, action, before_data, after_data, actor, note)
  values (p_source_id, old_row.tag_id, p_status, to_jsonb(old_row), to_jsonb(new_row), auth.uid(), v_note);
end;
$function$;

create or replace function api_private.delete_tag_source(p_source_id uuid)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  old_row public.tag_sources;
begin
  perform api_private.assert_source_editor();
  delete from public.tag_sources where id = p_source_id and source_type like 'editorial%' returning * into old_row;
  if not found then raise exception 'This editorial source no longer exists. Reload the entry.' using errcode = 'PT409'; end if;
  insert into public.tag_source_log (source_id, tag_id, action, before_data, actor)
  values (p_source_id, old_row.tag_id, 'delete', to_jsonb(old_row), auth.uid());
end;
$function$;

create or replace function public.save_tag_source(p_tag_id uuid, p_source_id uuid, p_source jsonb)
returns uuid language sql set search_path to '' as
$function$select api_private.save_tag_source($1, $2, $3)$function$;
create or replace function public.review_tag_source(p_source_id uuid, p_status text, p_note text default null)
returns void language sql set search_path to '' as
$function$select api_private.review_tag_source($1, $2, $3)$function$;
create or replace function public.delete_tag_source(p_source_id uuid)
returns void language sql set search_path to '' as
$function$select api_private.delete_tag_source($1)$function$;

revoke all on function api_private.reset_changed_source_review() from public, anon, authenticated;
revoke all on function api_private.tag_text_key(text, boolean) from public, anon, authenticated;
revoke all on function api_private.missing_tag_passage(uuid, text[]) from public, anon, authenticated;
revoke all on function api_private.assert_source_editor() from public, anon, authenticated;
revoke all on function api_private.save_tag_source(uuid, uuid, jsonb), api_private.review_tag_source(uuid, text, text),
  api_private.delete_tag_source(uuid), public.save_tag_source(uuid, uuid, jsonb),
  public.review_tag_source(uuid, text, text), public.delete_tag_source(uuid) from public, anon;
grant execute on function api_private.save_tag_source(uuid, uuid, jsonb), api_private.review_tag_source(uuid, text, text),
  api_private.delete_tag_source(uuid), public.save_tag_source(uuid, uuid, jsonb),
  public.review_tag_source(uuid, text, text), public.delete_tag_source(uuid) to authenticated, service_role;

-- The inbox check and the public reference list learn about rejection.
do $patch$
declare
  src text;
  part record;
begin
  for part in select * from (values
    ('api_private.review_tag_sources(uuid,uuid[],text)',
     $a$and nullif(btrim(s.claim_summary), '') is not null));$a$,
     $b$and nullif(btrim(s.claim_summary), '') is not null
           and s.rejected_at is null));$b$),
    ('api_private.get_tag_reference_links(uuid)',
     $a$and s.source_url is not null$a$,
     $b$and s.source_url is not null
     and s.rejected_at is null$b$)
  ) p(fn, old_text, new_text) loop
    src := pg_get_functiondef(part.fn::regprocedure);
    if position(part.new_text in src) > 0 then continue; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
    if (length(src) - length(replace(src, part.old_text, ''))) / length(part.old_text) <> 1 then
      raise exception 'Expected exactly one match in %: %', part.fn, left(part.old_text, 60);
    end if;
    execute replace(src, part.old_text, part.new_text);
  end loop;
end
$patch$;

do $verify$
begin
  if has_function_privilege('anon', 'public.save_tag_source(uuid,uuid,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.review_tag_source(uuid,text,text)', 'execute')
     or has_function_privilege('anon', 'public.delete_tag_source(uuid)', 'execute')
     or has_table_privilege('anon', 'public.tag_source_log', 'select') then
    raise exception 'Source editing must not be reachable for anon';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
commit;
