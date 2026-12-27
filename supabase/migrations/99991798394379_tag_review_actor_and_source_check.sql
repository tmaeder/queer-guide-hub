-- Tag source review: name the reviewer, check the real sources.
--
-- 227 glossary articles carry the finding high_risk_missing_source while their
-- evidence reads status=complete. A migration set source_review_status to
-- 'complete', but none of their sources (one editorial source each) was ever
-- verified, and the finding counts only verified sources. The status was a
-- claim, not a check.
--
-- A person could not close the finding either:
--   * log_unified_tag_change() takes its actor from app.actor alone. PostgREST
--     cannot set that GUC, so a signed-in editor saving a tag in the editor
--     was logged as 'system:trigger'. On a human_reviewed tag (all 227) the
--     guard against automatic changes then refused the edit.
--   * The review inbox refused to approve this finding at all, and the editor
--     only stamps verified_at on public legal citations, never on an
--     editorial source.
--
-- This migration:
--   1. log_unified_tag_change() records a signed-in staff account as
--      'user:<uid>' (after any declared actor, e.g.
--      'admin:unified-review user:<uid>'). Everything else is unchanged: no
--      session, a service key, a member account or an explicit 'system:%'
--      actor still counts as automatic, and the human_reviewed guard still
--      refuses it.
--   2. api_private.review_tag_sources() lets a staff reviewer confirm the
--      sources they opened. It checks each one: it must belong to the tag and
--      be a public formal citation, or an editorial source with a web address
--      and a stated claim. Only then does it stamp verified_at, set
--      source_review_status 'complete' and record source_reviewed_at.
--   3. The review inbox approves high_risk_missing_source through it, with
--      the source ids the reviewer ticked.
--
-- No data is changed here: the 227 stay flagged until a person checks them.

begin;

create or replace function public.log_unified_tag_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_declared text := nullif(btrim(current_setting('app.actor', true)), '');
  v_uid uuid := auth.uid();
  v_staff boolean := case when v_uid is null then false
    else api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]) end;
  -- A declared system actor stays a system actor even in a staff session; a
  -- signed-in staff account is named; anything else falls back as before.
  v_actor text := case
    when v_declared like 'system:%' then v_declared
    when v_staff then coalesce(v_declared || ' ', '') || 'user:' || v_uid::text
    else coalesce(v_declared, 'system:trigger') end;
  -- Recomputed by scheduled jobs, never human-curated.
  v_derived constant text[] := array[
    'usage_count', 'updated_at',
    'quality_score', 'quality_breakdown', 'last_quality_at', 'confidence_score',
    'prose_reviewed_at', 'enrichment_status'
  ];
begin
  if tg_op = 'UPDATE' then
    if old.human_reviewed = true
       and v_actor like 'system:%'
       and public.tag_curated_change(to_jsonb(old) - v_derived, to_jsonb(new) - v_derived) then
      raise exception 'human_reviewed tag % cannot be modified by %', old.id, v_actor;
    end if;
    insert into tag_change_log(tag_id, action_type, before_data, after_data, actor)
      values (old.id, 'update', to_jsonb(old), to_jsonb(new), v_actor);
    return new;
  elsif tg_op = 'DELETE' then
    insert into tag_change_log(tag_id, action_type, before_data, actor)
      values (old.id, 'delete', to_jsonb(old), v_actor);
    return old;
  elsif tg_op = 'INSERT' then
    insert into tag_change_log(tag_id, action_type, after_data, actor)
      values (new.id, 'create', to_jsonb(new), v_actor);
    return new;
  end if;
  return null;
end;
$function$;

create or replace function api_private.review_tag_sources(p_tag_id uuid, p_source_ids uuid[], p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_ids uuid[] := array(select distinct x from unnest(coalesce(p_source_ids, '{}'::uuid[])) x where x is not null);
  v_status text;
  v_bad text;
begin
  if auth.uid() is null
     or not api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]) then
    raise exception 'Source review requires a signed-in staff account' using errcode = '42501';
  end if;
  select t.status into v_status from public.unified_tags t where t.id = p_tag_id for update;
  if v_status is distinct from 'active' then
    raise exception 'This tag is not active';
  end if;
  if cardinality(v_ids) = 0 then
    raise exception 'Select the sources you checked';
  end if;
  select string_agg(x::text, ', ') into v_bad
    from unnest(v_ids) x
   where not exists (select 1 from public.tag_sources s where s.id = x and s.tag_id = p_tag_id);
  if v_bad is not null then
    raise exception 'Not a source of this tag: %', v_bad;
  end if;
  select string_agg(coalesce(s.source_url, s.id::text), ', ') into v_bad
    from public.tag_sources s
   where s.id = any(v_ids)
     and not (coalesce(s.is_public, false)
       or (s.source_type like 'editorial%'
           and coalesce(s.source_url, '') ~ '^https?://'
           and nullif(btrim(s.claim_summary), '') is not null));
  if v_bad is not null then
    raise exception 'These sources cannot support the entry: %. An editorial source needs a web address and a summary of what it supports.', v_bad;
  end if;

  update public.tag_sources s set verified_at = now() where s.id = any(v_ids);

  perform set_config('app.actor', 'admin:source-review', true);
  update public.unified_tags t
     set source_review_status = 'complete',
         source_reviewed_at = now(),
         source_review_note = coalesce(nullif(btrim(p_note), ''), 'Sources checked by a reviewer')
   where t.id = p_tag_id;

  return jsonb_build_object('ok', true, 'verified_sources', cardinality(v_ids));
end;
$function$;

revoke all on function api_private.review_tag_sources(uuid, uuid[], text) from public, anon, authenticated;

comment on function api_private.review_tag_sources(uuid, uuid[], text) is
  'A staff reviewer confirms the tag sources they checked. Each must belong to the tag and be a public formal citation or an editorial source with a web address and a stated claim. Stamps verified_at and source_reviewed_at; called by admin_review_action.';

do $wire$
declare
  v_def text := pg_get_functiondef('api_private.admin_review_action(text,uuid,text,text,boolean,jsonb)'::regprocedure);
  v_anchor text := $a$else raise exception 'Correct the category or source evidence in the editor first, then refresh the queue.'; end if;$a$;
  v_branch text := $b$elsif v_issue='high_risk_missing_source' and p_action='approve' then
     perform api_private.review_tag_sources(v_entity,
      array(select jsonb_array_elements_text(coalesce(p_payload->'source_ids','[]'::jsonb))::uuid),p_notes);
    else raise exception 'Correct the category in the editor first, then refresh the queue.'; end if;$b$;
begin
  if position('api_private.review_tag_sources(' in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'admin_review_action: tag-editorial fallback not found exactly once';
  end if;
  execute replace(v_def, v_anchor, v_branch);
end
$wire$;

-- Postconditions.
do $verify$
declare
  v_trg text := regexp_replace(pg_get_functiondef('public.log_unified_tag_change()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('auth.uid()' in v_trg) = 0 or position($s$'user:' || v_uid::text$s$ in v_trg) = 0 then
    raise exception 'P1 failed: the tag audit does not name the signed-in reviewer';
  end if;
  if position($s$v_actor like 'system:%'$s$ in v_trg) = 0
     or position($s$coalesce(v_declared, 'system:trigger')$s$ in v_trg) = 0
     or position('cannot be modified by' in v_trg) = 0 then
    raise exception 'P2 failed: the guard against automatic changes to reviewed tags is gone';
  end if;
  if position('api_private.review_tag_sources(' in regexp_replace(pg_get_functiondef(
       'api_private.admin_review_action(text,uuid,text,text,boolean,jsonb)'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3 failed: the review inbox cannot confirm checked sources';
  end if;
  if has_function_privilege('anon', 'api_private.review_tag_sources(uuid,uuid[],text)', 'execute')
     or has_function_privilege('authenticated', 'api_private.review_tag_sources(uuid,uuid[],text)', 'execute') then
    raise exception 'P4 failed: source review is callable outside the review inbox';
  end if;
end
$verify$;

commit;
