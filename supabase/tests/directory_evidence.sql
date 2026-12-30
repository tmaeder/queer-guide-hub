begin;
do $test$
declare test_id uuid:=gen_random_uuid(); affected int;
begin
 if api_private.directory_trusted(null) then raise exception 'anonymous trust'; end if;
 if exists(select from api_private.cruising_spots_search()) then raise exception 'anonymous spots'; end if;
 if has_function_privilege('anon','public.directory_admin(text,uuid,jsonb)','execute')
 or has_function_privilege('authenticated','public.directory_research_save(jsonb,jsonb)','execute')
 then raise exception 'wrong grants';end if;
 insert into api_private.directory_decisions(kind,entity_id,verdict,locked)
 values('venue',test_id,'review',true);
 if api_private.directory_visible('venue',test_id) then raise exception 'unreviewed listing';end if;
 if public.directory_research_save(jsonb_build_object('kind','venue','entity_id',test_id,'revision',1),
 '{"verdict":"supported"}') then raise exception 'overwrote locked review';end if;
 update api_private.directory_decisions set verdict='supported' where entity_id=test_id;
 if not api_private.directory_visible('venue',test_id) then raise exception 'confirmed listing';end if;
 select count(*) into affected from api_private.directory_history where entity_id=test_id and previous->>'verdict'='review';
 if affected<>1 then raise exception 'missing previous state'; end if;
end $test$;
rollback;
