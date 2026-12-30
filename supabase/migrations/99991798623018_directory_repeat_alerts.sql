-- Two probes can describe the same URL failure differently. Keep 410s,
-- provider reports and explicit closure notices distinct.
create function api_private.directory_alert_key(evidence text) returns text
language sql immutable strict security invoker set search_path='' as $$
 select string_agg(distinct reason,E'\n' order by reason)
 from (select regexp_replace(line,'^Website (check failed|returned 404): (https?://[^[:space:]]+)$','Website unreachable: \2') reason
       from unnest(string_to_array(evidence,E'\n')) as r(line)) x
$$;

revoke all on function api_private.directory_alert_key(text) from public,anon,authenticated;

do $migration$
declare previous text:=pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
 updated text;
begin
 updated:=replace(previous,$old$q.details->>'evidence'=c.evidence and coalesce(q.resolved_at,q.created_at)$old$,
   $new$api_private.directory_alert_key(q.details->>'evidence')=api_private.directory_alert_key(c.evidence) and coalesce(q.resolved_at,q.created_at)$new$);
 if previous=updated then raise exception 'Unexpected watch definition';end if;
 execute updated;
end $migration$;
