-- Merging two events left work behind: other open duplicate pairs that named the merged row, and the
-- "possible duplicate" finding on the surviving event, each needing its own click. Pairs were also queued
-- in the same run that merged one of their sides. On 2026-12-26 9 of 126 open pairs had a merged side.
--
-- reconcile_duplicate_event_quality() already runs in the transaction of every event merge. It now also
-- closes those pairs, the findings that rested on them, and the listed cases. If the surviving event and
-- the third one are duplicates too, the nightly search queues that pair under its real ids.
create or replace function public.reconcile_duplicate_event_quality()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_id constant uuid:=new.id; v_pairs uuid[]; v_partners uuid[]; v_issues uuid[];
begin
 if new.duplicate_of_id is null or old.duplicate_of_id is not distinct from new.duplicate_of_id then return new;end if;

 with closed as (
  update public.dedup_review_queue set status='superseded',reviewed_at=now(),
   reviewer_note=coalesce(reviewer_note,'auto: one side was merged into another event')
  where status='open' and entity_type='event' and new.id in (keep_id,drop_id)
  returning id,case when keep_id=v_id then drop_id else keep_id end partner)
 select array_agg(id),array_agg(partner) into v_pairs,v_partners from closed;

 with done as (
  update public.event_quality_issues i set status='resolved',resolution='event_became_duplicate',resolved_at=now(),reviewed_at=now()
  where i.event_id=new.id and i.status='open' returning i.id),
 partner as (
  update public.event_quality_issues i set status='resolved',resolution='duplicate_pair_closed',resolved_at=now()
  where i.event_id=any(v_partners||new.duplicate_of_id) and i.status='open' and i.issue_code='DEDUP_CANDIDATE'
   and not exists(select 1 from public.dedup_review_queue q where q.entity_type='event' and q.status='open'
     and i.event_id in (q.keep_id,q.drop_id) and q.id<>all(coalesce(v_pairs,'{}')))
  returning i.id)
 select array_agg(id) into v_issues from (select id from done union all select id from partner) x;
 delete from public.event_quality_current where event_id=new.id;

 -- A case someone is deciding right now stays; the 15-minute worklist refresh closes it.
 update public.admin_review_cases set active=false,updated_at=now() where id in (
  select id from public.admin_review_cases where active and case_key=any(
   array(select 'dedup-review:'||x from unnest(v_pairs) x)||array(select 'event-quality:'||x from unnest(v_issues) x)
   ||array['venue:'||new.id])
  for update skip locked);
 return new;
end $$;
revoke all on function public.reconcile_duplicate_event_quality() from public,anon,authenticated;

create or replace function api_private.skip_merged_dedup_pair()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
 if new.status='open' and new.entity_type='event'
  and exists(select 1 from public.events where id in (new.keep_id,new.drop_id) and duplicate_of_id is not null) then return null;end if;
 return new;
end $$;
revoke all on function api_private.skip_merged_dedup_pair() from public,anon,authenticated;
-- Before dedup_decision_evidence (triggers fire in name order).
create or replace trigger a0_skip_merged_dedup_pair before insert on public.dedup_review_queue
 for each row execute function api_private.skip_merged_dedup_pair();

update public.dedup_review_queue q set status='superseded',reviewed_at=now(),
 reviewer_note=coalesce(reviewer_note,'auto: one side was merged into another event')
where q.status='open' and q.entity_type='event'
 and exists(select 1 from public.events e where e.id in (q.keep_id,q.drop_id) and e.duplicate_of_id is not null);
