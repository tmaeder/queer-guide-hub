-- Isolated fixture database with the production venues columns and pg_trgm.
insert into public.venues(id,name,city_id,country_id,address) values
 ('00000000-0000-0000-0000-000000000001','Exact Club','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','1 Club Street'),
 ('00000000-0000-0000-0000-000000000002','Unrelated Restaurant','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','2 Other Street');
do $test$
declare before_context jsonb; after_context jsonb; city uuid:='00000000-0000-0000-0000-000000000010'; country uuid:='00000000-0000-0000-0000-000000000020';
begin
 before_context:=api_private.review_venue_catalogue_context(city,country,'Exact Club');
 assert jsonb_array_length(before_context)=1;
 update public.venues set address='3 Other Street' where name='Unrelated Restaurant';
 assert before_context=api_private.review_venue_catalogue_context(city,country,'Exact Club'),
  'Unrelated catalogue edit resets blocked event research';
 update public.venues set address='4 Club Street' where name='Exact Club';
 after_context:=api_private.review_venue_catalogue_context(city,country,'Exact Club');
 assert before_context<>after_context, 'Changed candidate evidence did not reset research';
 update public.venues set closed_at=now() where name='Exact Club';
 assert api_private.review_venue_catalogue_context(city,country,'Exact Club')='[]'::jsonb;
end $test$;
