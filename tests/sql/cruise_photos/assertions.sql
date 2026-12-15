do $$begin
 if exists(select 1 from events e join expected_photos p using(id) join before_photos b using(id) where b.record->'images'='null'::jsonb and e.images[1] is distinct from p.image_url) then raise exception 'Cruise did not receive its verified photo';end if;
 if exists(select 1 from events where coalesce(array_length(images,1),0)=0) then raise exception 'Cruise photo coverage incomplete';end if;
 if exists(select 1 from events e join before_photos b using(id) where to_jsonb(e)-array['images','field_provenance'] is distinct from b.record-array['images','field_provenance']) then raise exception 'Photo import changed sailing facts';end if;
 if exists(select 1 from events e join before_photos b using(id) where (case when jsonb_typeof(b.record->'images')='array' then jsonb_array_length(b.record->'images') else 0 end)>0 and to_jsonb(e) is distinct from b.record) then raise exception 'Existing event photo or provenance changed';end if;
 if exists(select 1 from events e join before_photos b using(id) where e.field_provenance->>'fixture_fact' is distinct from 'preserve') then raise exception 'Unrelated provenance lost';end if;
 if exists(select 1 from tour_departures where image_url ~* '(\.svg($|\?)|Disclaimer-Icon)') then raise exception 'Cruise badge kept as photo';end if;
 if (select count(*) from tour_departures)<>14 then raise exception 'Badge fixture missing';end if;
 if not exists(select 1 from jsonb_array_elements(list_cruises(p_limit=>200)->'items') x where x->'image_metadata'->>'credit' is not null and x->>'image' is not null) then raise exception 'Cruise list lost photo credit';end if;
 if (select prosecdef from pg_proc where oid='public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure) then raise exception 'Cruise list bypasses RLS';end if;
end$$;
update events set is_public=false where id=(select id from events order by id limit 1);
set role anon;
do $$declare page jsonb;begin
 page:=list_cruises(p_limit=>200);
 if (page->>'total')::int<>446-1 then raise exception 'Hidden cruise leaked through list';end if;
 if exists(select 1 from jsonb_array_elements(page->'items') x where x->>'image' is null) then raise exception 'Public cruise photo missing';end if;
end$$;
reset role;
