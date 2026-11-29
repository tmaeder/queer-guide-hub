-- Empty optional source codes must fall back to a populated country name.
DO $fix$
DECLARE d text;old_expr text:=$old$coalesce(v_loc->>'country_code', v_loc->>'countryCode', v_loc->>'country', v_norm->>'country')$old$;
new_expr text:=$new$coalesce(nullif(btrim(v_loc->>'country_code'),''), nullif(btrim(v_loc->>'countryCode'),''), nullif(btrim(v_loc->>'country'),''), nullif(btrim(v_norm->>'country'),''))$new$;
BEGIN
 d:=pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
 IF strpos(d,new_expr)>0 THEN RETURN;END IF;
 IF strpos(d,old_expr)=0 THEN RAISE EXCEPTION 'Event country lookup contract changed';END IF;
 EXECUTE replace(d,old_expr,new_expr);
END $fix$;
