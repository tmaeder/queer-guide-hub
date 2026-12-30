-- Prevent an old access denial alternating with a fresher sweep result on each review.
do $migration$
declare previous text:=pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
 updated text;
begin
 updated:=replace(previous,
   $old$and c.input_url=a.website and c.link_status in ('blocked_access','blocked_403_429','blocked_robots')$old$,
   $new$and c.input_url=a.website and c.link_status in ('blocked_access','blocked_403_429','blocked_robots')
      and not exists(select from public.directory_social_checks d
        where d.kind=a.kind and d.entity_id=a.id and d.evidence->>'checked_url'=a.website
          and d.checked_at>=c.last_checked_at and d.checked_at>now()-interval '30 days'
          and d.evidence->>'website' in ('Publisher HTTP 404','Publisher HTTP 410'))$new$);
 if updated=previous then raise exception 'Unexpected watch definition';end if;
 updated:=replace(updated,$old$and c.last_checked_at>s.checked_at and c.link_status='ok'$old$,
  $new$and c.last_checked_at>s.checked_at and (c.link_status='ok' or
    (c.link_status in ('blocked_access','blocked_403_429','blocked_robots') and exists(
      select from public.review_queue r where r.entity_type=s.kind and r.entity_id=s.entity_id
       and r.status='pending' and r.review_type='directory_closure_check'
       and r.details->>'evidence' in ('Website returned 404: '||a.website,'Website access restricted: '||a.website))))$new$);
 execute updated;
end $migration$;
