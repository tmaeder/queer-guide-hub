-- The event cleanup worker can turn exactly one attribute-free paragraph
-- wrapper into the same literal plain text. This is not a new translation
-- source: preserve current reviewed locales and rebind only their exact
-- previous source hash. All actual wording, markup/entity or staff source
-- changes retain the existing invalidation and requeue path.
do $patch$
declare d text;a text;b text;
begin
 d:=pg_get_functiondef('public.trg_translation_source_changed()'::regprocedure);
 a:=$a$    v_new := to_jsonb(new) ->> v_field;$a$;
 b:=a||$b$

    -- Narrow, system-only wrapper removal; do not try to prove arbitrary
    -- HTML equivalence or turn source edits into translation approval.
    if TG_TABLE_NAME = 'events' and v_field = 'description'
       and auth.uid() is null
       and v_new is not null and v_new <> '' and v_new = btrim(v_new)
       and v_new !~ '[<>]' and v_new !~ '[[:cntrl:]]'
       and v_new !~ '&(#([0-9]+|[xX][0-9A-Fa-f]+)|[A-Za-z][A-Za-z0-9]+);'
       and to_jsonb(old) ->> v_field = '<p>' || v_new || '</p>'
       and (to_jsonb(new) -> v_col) is not distinct from (to_jsonb(old) -> v_col) then
      update public.content_translations
         set source_hash = public.translation_hash(v_new), updated_at = now()
       where table_name = TG_TABLE_NAME and record_id = new.id and field_name = v_field
         and status <> 'stale'
         and source_hash = public.translation_hash(to_jsonb(old) ->> v_field);
      -- Rebind only waiting jobs carrying this exact old hash. Running,
      -- completed or unrelated jobs retain their original receipt/claim.
      update public.translation_jobs
         set source_hash = public.translation_hash(v_new), updated_at = now()
       where entity_type = TG_TABLE_NAME and entity_id = new.id and field = v_field
         and status = 'pending'
         and source_hash = public.translation_hash(to_jsonb(old) ->> v_field);
      continue;
    end if;$b$;
 if position(b in d)=0 then
   if (length(d)-length(replace(d,a,'')))/length(a)<>1 then
     raise exception 'Event translation wrapper-equivalence anchor changed';
   end if;
   execute replace(d,a,b);
 end if;
end $patch$;
