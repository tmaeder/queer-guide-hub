insert into venues(id,name,address,description,website,latitude,longitude) values
 ('00000000-0000-0000-0000-000000000001','Existing club','Old address',null,null,47,8),
 ('00000000-0000-0000-0000-000000000002','Other club','New address','New summary','https://club.example',48,9);
insert into dedup_review_queue(id,entity_type,keep_id,drop_id) values
 ('00000000-0000-0000-0000-000000000003','venue','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
do $$
declare preview jsonb; result jsonb; ka uuid:='00000000-0000-0000-0000-000000000001'; kb uuid:='00000000-0000-0000-0000-000000000002'; q uuid:='00000000-0000-0000-0000-000000000003'; audit_id uuid;
begin
 preview:=preview_dedup_review_merge(q);
 assert preview#>>'{automatic,address}'='Old address';
 assert preview#>>'{automatic,description}'='New summary';
 assert preview#>>'{automatic,website}'='https://club.example';
 assert preview#>>'{keep,coordinates,latitude}'='47';
 assert not (preview->'keep') ? 'id';
 assert not (preview->'keep') ? 'duplicate_of_id';
 assert (preview_dedup_review_merge(q,kb)->>'drop_id')=ka::text;
 begin
  perform api_private.approve_dedup_review_fields(q,null,jsonb_build_object('id',kb),'stale');
  raise exception 'stale revision accepted';
 exception when serialization_failure then null; end;
 begin
  perform api_private.approve_dedup_review_fields(q,null,jsonb_build_object('id',kb),preview->>'revision');
  raise exception 'identity change accepted';
 exception when others then if sqlerrm not like 'field % cannot be selected%' then raise; end if; end;
 begin
  perform api_private.approve_dedup_review_fields(q,null,'{"address":"00000000-0000-0000-0000-000000000099"}',preview->>'revision');
  raise exception 'outside source accepted';
 exception when others then if sqlerrm<>'field source must be one of the pair' then raise; end if; end;
 update venues set phone='changed concurrently' where id=ka;
 begin
  perform api_private.approve_dedup_review_fields(q,null,jsonb_build_object('address',kb),preview->>'revision');
  raise exception 'concurrent edit overwritten';
 exception when serialization_failure then null; end;
 update venues set latitude=100 where id=kb;
 preview:=preview_dedup_review_merge(q);
 begin
  perform api_private.approve_dedup_review_fields(q,null,jsonb_build_object('coordinates',kb),preview->>'revision');
  raise exception 'out of range coordinates accepted';
 exception when others then if sqlerrm<>'choose complete coordinates within range' then raise; end if; end;
 assert (select status='open' from dedup_review_queue where id=q);
 update venues set latitude=48 where id=kb;
 preview:=preview_dedup_review_merge(q);
 -- Dispatch integration: keep a blank description deliberately; choose donor
 -- address and coordinates; leave website on the real automatic gap policy.
 perform api_private.triage_action(q,'dedup-review','approve',p_payload=>jsonb_build_object(
   'field_choices',jsonb_build_object('address',kb,'description',ka,'coordinates',kb),'merge_revision',preview->>'revision'));
 assert (select address='New address' and description is null and website='https://club.example' and latitude=48 and longitude=9 from venues where id=ka);
 assert (select duplicate_of_id=ka from venues where id=kb);
 select merge_audit_id into audit_id from dedup_review_queue where id=q;
 assert (select details#>>'{field_transfer,manual_selection,address}'='New address' from venue_merge_audit where id=audit_id);
 -- Real undo trigger restores selected fields and automatic supplements.
 update venue_merge_audit set undone_at=now() where id=audit_id;
 assert (select address='Old address' and description is null and website is null and latitude=47 and longitude=8 from venues where id=ka);
end$$;
-- ACL checks and privileged preview's runtime authorization.
do $$begin
 assert not has_function_privilege('anon','public.preview_dedup_review_merge(uuid,uuid)','execute');
 assert not has_function_privilege('authenticated','api_private.approve_dedup_review_fields(uuid,uuid,jsonb,text)','execute');
 assert has_function_privilege('authenticated','public.preview_dedup_review_merge(uuid,uuid)','execute');
 perform set_config('test.admin','false',true);
 begin
  perform preview_dedup_review_merge('00000000-0000-0000-0000-000000000003');
  raise exception 'ordinary member read privileged preview';
 exception when insufficient_privilege then null; end;
end$$;
