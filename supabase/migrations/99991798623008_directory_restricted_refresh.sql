-- The watch refreshes stale evidence text. A pending case with a current,
-- restricted site must survive that refresh even if the old reason was edited.
do $migration$
declare
  previous text := pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
  updated text;
begin
  updated := replace(previous,
    $old$and q.details->>'evidence' in ('Website returned 404: '||a.website,'Website access restricted: '||a.website)$old$,
    $new$and (q.details->>'evidence' in ('Website returned 404: '||a.website,'Website access restricted: '||a.website)
        or q.details#>>'{research,evidence}' in ('Website returned 404: '||a.website,'Website access restricted: '||a.website)
        or q.details->>'prior_evidence'='Website returned 404: '||a.website)$new$);
  if previous=updated then raise exception 'Unexpected directory watch definition'; end if;
  execute updated;
end $migration$;
