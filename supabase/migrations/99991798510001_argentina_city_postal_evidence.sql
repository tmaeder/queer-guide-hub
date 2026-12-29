-- Correo Argentino: https://www.correoargentino.com.ar/formularios/cpa
-- The first CPA letter denotes province, four digits the city, and final three
-- letters the delivery area. Old four-digit CPs remain useful historical
-- locality evidence; a city prefix is not a full delivery address. No changes
-- to stored postal codes, receipts, city records, or other countries' matching.
do $patch$
declare d text;a text;b text;
begin
 d:=pg_get_functiondef('public.city_resolve_or_create(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text)'::regprocedure);
 a:=$a$  v_postal := nullif(btrim(p_postal_code), '');
  IF v_postal IS NOT NULL THEN$a$;
 b:=$b$  v_postal := nullif(btrim(p_postal_code), '');
  -- AR only: exact legacy CP, CPA city-prefix or complete CPA; no conversion
  -- between forms and no inferred postal code. Malformed/location-range input
  -- cannot veto a valid name match or create a false postal identity.
  IF v_country_cc = 'AR' AND v_postal IS NOT NULL
     AND v_postal !~* '^([0-9]{4}|[A-HJ-NP-Z][0-9]{4}([A-Z]{3})?)$' THEN
    v_postal := NULL;
  END IF;
  IF v_postal IS NOT NULL THEN$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'City resolver postal evidence anchor not found exactly once';end if;
  execute replace(d,a,b);
 end if;
end $patch$;
