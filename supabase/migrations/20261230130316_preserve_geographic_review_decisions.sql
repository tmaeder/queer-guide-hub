-- A terminal city decision is still used by reconcile_city_links for its
-- evidence fingerprint. Keep it and the correction receipt for the existing
-- 90-day window. Leave pending rows and unrelated cleanup unchanged.
do $patch$
declare
 src text:=pg_get_functiondef('public.run_review_queue_retention(integer)'::regprocedure);
 original text:=$old$WHERE r2.status <> 'pending'
         OR r2.created_at < now() - interval '90 days'$old$;
 replacement text:=$new$WHERE CASE
        WHEN r2.status <> 'pending' AND (
          r2.review_type='city_link_corrected'
          OR (r2.review_type='city_link_conflict' AND r2.details ? 'evidence'
              AND NOT r2.details ? 'auto_closed')
        ) THEN coalesce(r2.resolved_at,r2.created_at) < now() - interval '90 days'
        ELSE r2.status <> 'pending' OR r2.created_at < now() - interval '90 days'
      END$new$;
begin
 if array_length(string_to_array(src,original),1)<>2 then raise exception 'Review retention definition changed';end if;
 execute replace(src,original,replacement);
end $patch$;
