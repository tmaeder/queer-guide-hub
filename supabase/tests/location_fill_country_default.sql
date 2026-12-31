begin;
-- Exercise the installed resolver branches with no writes or city creation.
create function pg_temp.probe213(text,uuid,text,text,numeric,numeric,text,text,text,boolean,text,text,uuid,text)
returns table(city_id uuid,action text,reason text,match_type text) language sql as $stub$
 select null::uuid,'skip'::text,case when $10 then 'create' else 'match' end,null::text
$stub$;
do $test$
declare
 src text:=pg_get_functiondef('public.run_entity_location_fill(integer)'::regprocedure);
 branch text;
begin
 branch:=split_part(split_part(src,'-- City from name + coordinates, through the guarded resolver.',2),
                    'v_country := coalesce(r.country_id',1);
 if not exists(select from public.countries where code='CL' and latitude is not null and longitude is not null) then raise exception 'No test anchor';end if;
 if position('country_default' in branch)=0 or position('false, ''system''' in branch)=0 then
  raise exception 'Missing country-centre fallback';
 end if;
 branch:=replace(branch,'public.city_resolve_or_create(','pg_temp.probe213(');
 execute $run$
 do $probe$
 declare
  r record; o record; c record; v_city uuid; v_lat numeric; v_lng numeric;
  v_cres text; v_ckey text; v_xkey text;
 begin
  for r in select k.id country_id,k.id text_country,k.latitude+d.delta lat,k.longitude lng,
    'city'::text city_txt,null::text state,'venues'::text tbl,k.id,null::text postal_code,d.expected
    from public.countries k cross join (values (0::numeric,'text:skip:match'),(.00006,'text:skip:match'),(.01,'skip:create')) d(delta,expected)
    where k.code='CL'
  loop
   v_city:=null; v_cres:=null; v_ckey:=null; v_lat:=r.lat; v_lng:=r.lng;
 $run$||branch||$run$
   if v_cres is distinct from r.expected or v_ckey is null then
    raise exception 'Unexpected resolver path % for %',v_cres,r.expected;
   end if;
  end loop;
 end $probe$;
 $run$;
end $test$;
rollback;
