-- Imports go live first and are checked afterwards.
--
-- 99991798450102 sets every new live record back to hidden until the AI check
-- has run and someone has published it by hand. That is right for an editor's
-- own page. For imports it hid every new event and offer: on 2026-12-28 the
-- check job stood still from 10:21 UTC and nothing imported after that showed
-- up, and no step publishes a record once its check has passed.
--
-- It also raised "Publication paused" whenever a job brought a record back,
-- for example an offer that is in stock again or a city that regained content.
-- One such row would have aborted the whole batch.
--
-- Rule: a write without a signed-in person (import, cron, migration) goes live
-- directly. The check is still queued, and a failed check still appears in the
-- Quality view. A signed-in person has to wait for the check as before. Pages,
-- guides and people always wait, because a job must not publish those unread.

create function api_private.quality_automated(t text) returns boolean language sql stable set search_path='' as $$
 select (select auth.uid()) is null and t not in ('cms_pages','guides','personalities')
$$;
revoke all on function api_private.quality_automated(text) from public,anon,authenticated;

create or replace function api_private.track_quality() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb; prior jsonb; automated boolean:=api_private.quality_automated(tg_table_name);
begin
 if tg_op='DELETE' then
  delete from public.cms_quality where source_table=tg_table_name and source_id=old.id;
  return old;
 end if;
 r:=to_jsonb(new);
 if tg_op='UPDATE' then
  prior:=to_jsonb(old);
  if api_private.quality_snapshot(prior)=api_private.quality_snapshot(r)
   and prior->'data' is not distinct from r->'data'
   and prior->'review_status' is not distinct from r->'review_status'
   and prior->'status' is not distinct from r->'status'
   and prior->'workflow_state' is not distinct from r->'workflow_state'
   and prior->'safety_gated' is not distinct from r->'safety_gated'
   and (api_private.quality_live(tg_table_name,prior) or not api_private.quality_live(tg_table_name,r)) then return new; end if;
 end if;
 perform api_private.sync_quality(tg_table_name,r);
 -- Only stage actual inserts. A BEFORE INSERT rewrite would also change EXCLUDED
 -- during upserts and could turn off an existing, live record.
 -- An import stays live unless a rule already found a serious fault in it.
 if tg_op='INSERT' and api_private.quality_live(tg_table_name,r) and (not automated or exists(
  select from public.cms_quality where source_table=tg_table_name and source_id=new.id and state='blocked')) then
  case tg_table_name
   when 'events' then update public.events set is_public=false where id=new.id;
   when 'cms_pages' then update public.cms_pages set workflow_state='draft' where id=new.id;
   when 'guides' then update public.guides set status='draft' where id=new.id;
   when 'organizations' then update public.organizations set status='draft' where id=new.id;
   when 'personalities' then update public.personalities set visibility='private' where id=new.id;
   when 'marketplace_brands' then update public.marketplace_brands set publication_status='draft',status='pending' where id=new.id;
   when 'marketplace_listings' then update public.marketplace_listings set status='inactive' where id=new.id;
   when 'milestones' then update public.milestones set status='draft' where id=new.id;
   else return new;
  end case;
  update public.cms_quality set publication_requested=true where source_table=tg_table_name and source_id=new.id;
 elsif tg_op='UPDATE' and not api_private.quality_live(tg_table_name,prior) and api_private.quality_live(tg_table_name,r) then
  if not automated then perform api_private.check_quality(tg_table_name,new.id); end if;
  update public.cms_quality set publication_requested=false where source_table=tg_table_name and source_id=new.id and publication_requested;
 end if;
 return new;
end $$;

-- Publish what imports created while the gate was closed. Only records a job
-- inserted, which nobody has checked or decided on. The check stays queued.
do $$
declare held uuid[];
begin
 perform set_config('app.actor','migration:99991798458896_imports_publish_before_quality_check',true);
 select coalesce(array_agg(q.source_id),'{}') into held from public.cms_quality q
  where q.source_table='events' and q.publication_requested and q.state='pending' and q.decision is null
  and exists(select from public.content_revisions v where v.source_table='events' and v.source_id=q.source_id and v.op='I' and v.actor_kind='system');
 update public.events set is_public=true where id=any(held) and not is_public and duplicate_of_id is null;
 select coalesce(array_agg(q.source_id),'{}') into held from public.cms_quality q
  where q.source_table='marketplace_listings' and q.publication_requested and q.state='pending' and q.decision is null
  and exists(select from public.content_revisions v where v.source_table='marketplace_listings' and v.source_id=q.source_id and v.op='I' and v.actor_kind='system');
 -- Hiding a new offer also archived it in the same transaction. An offer that was
 -- archived later went out of sale and stays archived.
 update public.marketplace_listings set status='active',archived_at=null,archived_reason=null
  where id=any(held) and status='inactive' and duplicate_of_id is null and (archived_at is null or archived_at=created_at);
end $$;
