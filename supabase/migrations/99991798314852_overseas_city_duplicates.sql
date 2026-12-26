-- Cities of overseas territories were stored twice, once under the parent state: Bayamón in Puerto Rico
-- and again in the United States, Mariehamn in Åland and in Finland, Oranjestad in Aruba and in the
-- Netherlands. The geocoder reports the parent state's code for them. 99991791494561 solved this for
-- France inside the resolver; this extends that rule to the US, Dutch and Finnish territories.
--
-- Then the duplicates are merged into the row filed under the territory. Each pair was read by hand on
-- 2026-12-26: same name, 0-5 km apart. Two pairs are plain wrong countries: "Laredo, Mexico" (its venues
-- say Texas) and "Santo Tomé, Brazil" (its venue says Corrientes, Argentina). Niagara Falls ON/NY are
-- two real cities and stay. Merges are reversible with unmerge_cities.
create or replace function public.overseas_country_code(p_parent text,p_lat numeric,p_lng numeric)
returns text language sql immutable parallel safe set search_path to '' as $$
 select case when p_parent='FR' then public.french_overseas_country_code(p_lat,p_lng) else (
  select t.code from (values
   ('US','PR',17.85,18.55,-68.0,-65.15),('US','VI',17.6,18.45,-65.15,-64.5),('US','GU',13.2,13.7,144.6,145.0),
   ('US','MP',14.0,20.6,144.8,146.2),('US','AS',-14.7,-11.0,-171.2,-168.0),
   ('NL','AW',12.35,12.7,-70.15,-69.8),('NL','CW',11.95,12.45,-69.25,-68.65),('NL','BQ',12.0,12.35,-68.5,-68.1),
   ('NL','BQ',17.45,17.7,-63.3,-62.9),('NL','SX',17.98,18.065,-63.15,-62.98),
   ('FI','AX',59.7,60.7,19.2,21.1)) t(parent,code,la1,la2,lo1,lo2)
  where t.parent=p_parent and p_lat between t.la1 and t.la2 and p_lng between t.lo1 and t.lo2 limit 1) end
$$;
revoke all on function public.overseas_country_code(text,numeric,numeric) from public,anon,authenticated;
grant execute on function public.overseas_country_code(text,numeric,numeric) to service_role;

do $patch$
declare v_fn regprocedure; v_def text; v_from text; v_to text;
begin
 select oid::regprocedure into strict v_fn from pg_proc where proname='city_resolve_or_create' and pronamespace='public'::regnamespace;
 v_def:=pg_get_functiondef(v_fn);
 if position('public.overseas_country_code(' in v_def)>0 then return;end if; -- functiondef-assert-ok: idempotence test on a call no comment contains
 for v_from,v_to in select * from (values
   ('IF v_country_cc = ''FR'' THEN','IF v_country_cc IN (''FR'',''US'',''NL'',''FI'') THEN'),
   ('public.french_overseas_country_code(p_lat, p_lng)','public.overseas_country_code(v_country_cc, p_lat, p_lng)')) t(a,b)
 loop
  if (length(v_def)-length(replace(v_def,v_from,'')))/length(v_from)<>1 then raise exception 'resolver anchor not found exactly once: %',v_from;end if;
  v_def:=replace(v_def,v_from,v_to);
 end loop;
 execute v_def;
end $patch$;

do $merge$
declare r record; d public.cities;
begin
 perform set_config('app.actor','migration:99991798314852_overseas_city_duplicates',true);
 for r in select k.id keep_id,x.id drop_id,t.new_name from (values
   ('bayamon-1','bayamon',null),('carolina-2','carolina',null),('catano-1','catano','Cataño'),('loiza','lo-za','Loíza'),
   ('manat-1','manat',null),('mayagueez-1','mayagueez',null),('moca-2','moca',null),('rincon-1','rincon','Rincón'),
   ('rio-grande-1','r-o-grande-1','Río Grande'),('san-german-1','san-german','San Germán'),
   ('san-sebastian-4','san-sebastian-1','San Sebastián'),('oranjestad','oranjestad-1',null),('oranjestad','oranestad',null),
   ('mariehamn-1','mariehamn',null),('laredo','laredo-1',null),('santo-tome-1','santo-tome-2',null)) t(keep,gone,new_name)
  join public.cities k on k.slug=t.keep and k.duplicate_of_id is null
  join public.cities x on x.slug=t.gone and x.duplicate_of_id is null
  where public.haversine_m(k.latitude::numeric,k.longitude::numeric,x.latitude::numeric,x.longitude::numeric)<6000
 loop
  select * into d from public.cities where id=r.drop_id;
  perform public.merge_cities(r.keep_id,r.drop_id,false);
  update public.cities set wikidata_qid=coalesce(wikidata_qid,d.wikidata_qid),wikipedia_title=coalesce(wikipedia_title,d.wikipedia_title),
   description=coalesce(description,d.description),population=coalesce(population,d.population),name=coalesce(r.new_name,name)
  where id=r.keep_id;
 end loop;

 -- Not duplicated, but filed under the parent state.
 for r in select c.id,n.id country_id from (values ('salinas','PR'),('san-lorenzo-2','PR'),('trujillo-alto','PR'),('vega-baja','PR'),
   ('christiansted','VI'),('st-john','VI'),('saint-croix-district','VI'),('simpson-bay','SX')) t(slug,code)
  join public.cities c on c.slug=t.slug and c.duplicate_of_id is null
  join public.countries p on p.id=c.country_id join public.countries n on n.code=t.code
  where public.overseas_country_code(p.code,c.latitude::numeric,c.longitude::numeric)=t.code
 loop
  update public.cities set country_id=r.country_id where id=r.id;
 end loop;

 if exists(select 1 from public.cities c join public.countries p on p.id=c.country_id where c.duplicate_of_id is null
   and c.slug in('bayamon','mariehamn','oranjestad-1','salinas','vega-baja') and p.code in('US','FI','NL')
   and public.overseas_country_code(p.code,c.latitude::numeric,c.longitude::numeric) is not null) then
  raise exception 'a territory city is still filed under its parent state';end if;
end $merge$;
