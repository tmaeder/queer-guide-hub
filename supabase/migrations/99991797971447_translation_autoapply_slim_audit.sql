-- auto_apply_ai_translation: stop copying the whole entity row into the audit.
--
-- Each call wrote an admin_review_repairs row holding to_jsonb() of the full
-- target record twice (before and after) plus the suggestion twice: 8.3 KB
-- stored, 13.5 KB raw, 86% of it the two record snapshots. At ~570 calls an
-- hour that is WAL the Realtime poller has to decode, and it is why
-- admin_review_repairs reached 1.8 GB. Nothing reads previous_value->'record'
-- or next_value->'record' back.
--
-- The translation changes one locale key of one *_i18n column. The audit now
-- keeps the full proposal (it already carries the English source and the
-- translation), the field and locale, that locale's value before and after,
-- and the record's updated_at. Existing audit rows are left as they are.
--
-- The live function has been patched by later migrations, so it is edited in
-- place from pg_get_functiondef() with an exactly-once anchor, not restated.

do $$
declare
  v_src text := pg_get_functiondef('public.auto_apply_ai_translation(uuid)'::regprocedure);
  v_from text := $a$values('ai_suggestion',s.id,'translation_autoapply:v1',jsonb_build_object('proposal',to_jsonb(s),'record',e),
  jsonb_build_object('proposal',next_s,'record',coalesce(after_record,e),'disposition',disposition));$a$;
  v_to text := $b$values('ai_suggestion',s.id,'translation_autoapply:v1',
  jsonb_build_object('proposal',to_jsonb(s),'field',field,'locale',s.locale,
   'locale_value',e->col->s.locale,'record_updated_at',e->'updated_at'),
  jsonb_build_object('proposal_status',next_s->>'status','applied_at',next_s->'applied_at',
   'locale_value',coalesce(after_record,e)->col->s.locale,
   'record_updated_at',coalesce(after_record,e)->'updated_at','disposition',disposition));$b$;
  v_n int;
begin
  if position(v_to in v_src) > 0 then
    raise notice 'auto_apply_ai_translation already writes the slim audit';
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
  if v_n <> 1 then
    raise exception 'audit anchor found % times in auto_apply_ai_translation, expected 1', v_n;
  end if;
  execute replace(v_src, v_from, v_to);
end
$$;

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('public.auto_apply_ai_translation(uuid)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position($q$'record',e)$q$ in v_src) > 0 or position($q$'record',coalesce(after_record,e)$q$ in v_src) > 0 then
    raise exception 'auto_apply_ai_translation still copies the whole record into the audit';
  end if;
  if position($q$'locale_value',e->col->s.locale$q$ in v_src) = 0 then
    raise exception 'auto_apply_ai_translation lost its audit of the changed locale';
  end if;
end
$verify$;
