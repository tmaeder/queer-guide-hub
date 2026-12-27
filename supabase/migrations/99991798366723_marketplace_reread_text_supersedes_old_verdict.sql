-- A shop page read again after 2026-12-27 brings the product text, but the staging
-- row keeps the verdict of 2026-12-02, "no queer-relevant signals", which was made
-- without any text. 99991798362783 lets such a row inherit the verdict of its
-- active listing only while the text is still missing, so the re-read itself took
-- it out of the group: 47 Salzgeber films on the first morning, about 470 rows by
-- the end of the catalogue. The old verdict says nothing about the new text.
do $patch$
declare
  v_def text := pg_get_functiondef('api_private.marketplace_stall_group(ingestion_staging)'::regprocedure);
  c_old constant text := $a$and nullif(btrim(s.normalized_data->>'description'), '') is null$a$;
  c_new constant text := $b$and (nullif(btrim(s.normalized_data->>'description'), '') is null
        or (s.raw_data->>'reader_version' = '2' and s.classification_result->>'classified_at' < '2026-12-27'))$b$;
begin
  if position(c_new in v_def) > 0 then return; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 then
    raise exception 'marketplace_stall_group: anchor not found exactly once';
  end if;
  execute replace(v_def, c_old, c_new);
end $patch$;
