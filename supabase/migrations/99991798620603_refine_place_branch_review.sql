-- Chains often publish one phone number for all branches. Require overlapping
-- names and physical evidence before suggesting non-exact names for review.
do $patch$
declare
  fn text:=pg_get_functiondef('api_private.place_identity_sweep(boolean,integer)'::regprocedure);
  old_filter text:=$old$length(a.domain)>4 and a.k<>b.k and extensions.similarity(a.k,b.k)>=0.4$old$;
  new_filter text:=$new$length(a.domain)>4 and a.k<>b.k and least(length(a.k),length(b.k))>=4
        and (strpos(' '||a.k||' ',' '||b.k||' ')>0 or strpos(' '||b.k||' ',' '||a.k||' ')>0)
        and (a.address=b.address and a.address~'[0-9]'
          or public.haversine_m(a.latitude,a.longitude,b.latitude,b.longitude)<=35)$new$;
begin
  if (length(fn)-length(replace(fn,old_filter,'')))<>length(old_filter) then
    raise exception 'Unexpected place identity filter';
  end if;
  execute replace(fn,old_filter,new_filter);
end $patch$;

-- Rebuild only untouched suggestions from the original pass.
update public.dedup_review_queue set status='superseded',reviewed_at=now()
where source='place_identity_v1' and status='open' and reviewer_id is null
  and reviewer_note is null and reviewed_at is null and coalesce(decision_kind,'inconclusive')='inconclusive';
