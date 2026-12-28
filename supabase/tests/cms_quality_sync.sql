-- Standalone transaction, no production content writes.
begin;
-- The gate binds signed-in people. Imports are covered by importsPublishBeforeQualityCheck.test.ts.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
create temporary table events(id uuid primary key, title text, description text, is_public boolean, safety_gated boolean);
create trigger cms_track_quality after insert or update or delete on events
 for each row execute function api_private.track_quality();
do $$
declare i uuid:=gen_random_uuid(); v uuid; q public.cms_quality;
begin
 insert into events values(i,'Quality fixture',null,false,false);
 select * into strict q from public.cms_quality where source_id=i;
 assert q.state='pending';
 v:=q.version;
 begin
  update events set is_public=true where id=i;
  raise exception 'pending publication accepted';
 exception when raise_exception then
  if sqlerrm not like 'Publication paused.%' then raise; end if;
 end;
 update public.cms_quality set output='{"quality_score":95,"issues":[{"severity":"high"}]}',due_at=null where source_id=i returning * into q;
 assert q.state='blocked';
 begin
  update events set is_public=true where id=i;
  raise exception 'critical publication accepted';
 exception when raise_exception then
  if sqlerrm not like 'Publication paused.%' then raise; end if;
 end;
 update events set description='Corrected' where id=i;
 update public.cms_quality set output='{"quality_score":95,"issues":[]}' where source_id=i and version=v;
 assert not found;
 update public.cms_quality set output='{"quality_score":80,"issues":[{"severity":"medium"}]}',due_at=null where source_id=i returning * into q;
 assert q.state='review';
 update public.cms_quality set output='{"quality_score":49,"issues":[]}' where source_id=i returning * into q;
 assert q.state='blocked';
 update public.cms_quality set output='{"quality_score":50,"issues":[]}' where source_id=i returning * into q;
 assert q.state='review';
 update public.cms_quality set decision='approved' where source_id=i returning * into q;
 assert q.state='approved';
 update events set is_public=true where id=i;
 update events set title='New title' where id=i;
 select * into strict q from public.cms_quality where source_id=i;
 assert q.state='pending' and q.decision is null;
 assert (select is_public from events where id=i);
 update public.cms_quality set output='{"quality_score":80,"issues":[]}',due_at=null where source_id=i returning * into q;
 assert q.state='passed';
 update events set safety_gated=true where id=i;
 select * into strict q from public.cms_quality where source_id=i;
 assert q.state='review' and q.due_at is null and q.source='{}';
 delete from events where id=i;
 assert not exists(select from public.cms_quality where source_id=i);
 assert not has_table_privilege('authenticated','public.cms_quality','update');
 assert not has_column_privilege('anon','public.cms_quality','output','select');
end $$;
rollback;
