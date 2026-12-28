-- A translation must not incidentally clear legacy website/ticket source links.
-- The listing URL sanitizer is deliberately unscoped; keep that safety gate
-- and the translation writer's strict before/after comparison unchanged.
-- Identify the known dependency before writing, retain the unapplied suggestion
-- and its review case, and wait for a separately reviewed link correction.
set local lock_timeout='5s';

create or replace function api_private.event_translation_blocking_links(p_website text,p_ticket_url text)
returns text[] language sql stable set search_path='' as $$
 select array_remove(array[
   case when public.listing_source_kind(p_website) in ('listing','booking') then 'website' end,
   case when public.listing_source_kind(p_ticket_url) in ('listing','booking') then 'ticket_url' end
 ]::text[],null)
$$;
revoke all on function api_private.event_translation_blocking_links(text,text) from public,anon,authenticated;
grant execute on function api_private.event_translation_blocking_links(text,text) to service_role;

do $patch$
declare
 v_src text:=pg_get_functiondef('public.auto_apply_ai_translation(uuid)'::regprocedure);
 v_from text:=$old$   result:=public.merge_i18n_translation(s.entity_type,s.entity_id,field,s.locale,s.proposed_value->>'value');$old$;
 v_to text:=$new$   if s.entity_type='events' and cardinality(api_private.event_translation_blocking_links(e->>'website',e->>'ticket_url'))>0 then
    -- Only replace a machine-owned generic error/empty note. Human notes, holds,
    -- approval, source links, locale maps and review-case activity stay intact.
    if s.status in ('pending','approved') and s.reviewer_id is null and coalesce(s.review_notes,'') in
      ('','auto-apply failed: Translation changed source facts or other locales') then
     update public.ai_suggestions set review_notes='auto-apply deferred: source link review required before translation',
      updated_at=now() where id=s.id;
    end if;
    return jsonb_build_object('status','skipped','reason','source_link_review_required',
      'blocking_fields',to_jsonb(api_private.event_translation_blocking_links(e->>'website',e->>'ticket_url')));
   end if;
   result:=public.merge_i18n_translation(s.entity_type,s.entity_id,field,s.locale,s.proposed_value->>'value');$new$;
 v_notes_from text:=$old$not in('','high-risk destination: human review before publishing')$old$;
 v_notes_to text:=$new$not in('','high-risk destination: human review before publishing','auto-apply deferred: source link review required before translation')$new$;
begin
 if position(v_to in v_src)=0 then
  if (length(v_src)-length(replace(v_src,v_from,'')))/length(v_from)<>1
    or (length(v_src)-length(replace(v_src,v_notes_from,'')))/length(v_notes_from)<>1 then
   raise exception 'Unexpected translation writer anchors; inspect before patching';
  end if;
  execute replace(replace(v_src,v_from,v_to),v_notes_from,v_notes_to);
 end if;
end $patch$;

-- A known unchanged dependency should not generate a failed write or endless
-- retry audits. Keep its unapplied review item visible; let it back into the
-- worklist on link correction, changed/expired source, merge or an existing locale.
do $batch$
declare
 v_src text:=pg_get_functiondef('api_private.process_automatic_translations(integer,boolean)'::regprocedure);
 v_from text:=$old$   and (retry.latest is null or retry.latest<now()-interval '15 minutes')$old$;
 v_to text:=$new$   and not (a.entity_type='events' and a.status in ('pending','approved') and a.reviewer_id is null
    and coalesce(a.review_notes,'')='auto-apply deferred: source link review required before translation'
    and (a.expires_at is null or a.expires_at>now())
    and exists(select 1 from public.events ev where ev.id=a.entity_id and ev.duplicate_of_id is null
     and to_jsonb(ev)->>(a.proposed_value->>'field') is not distinct from a.current_value->>'value'
     and nullif(btrim(to_jsonb(ev)->((a.proposed_value->>'field')||'_i18n')->>a.locale),'') is null
     and not exists(select 1 from public.content_translations t where t.table_name='events' and t.record_id=ev.id
      and t.field_name=a.proposed_value->>'field' and t.language=a.locale
      and (nullif(btrim(t.value),'') is not null or t.translated_by is not null or t.editorial_reviewed_by is not null))
     and cardinality(api_private.event_translation_blocking_links(ev.website,ev.ticket_url))>0))
   and (retry.latest is null or retry.latest<now()-interval '15 minutes')$new$;
begin
 if position(v_to in v_src)=0 then
  if (length(v_src)-length(replace(v_src,v_from,'')))/length(v_from)<>1 then
   raise exception 'Unexpected automatic translation batch anchor; inspect before patching';
  end if;
  execute replace(v_src,v_from,v_to);
 end if;
end $batch$;
