-- Ownership review uses the same cached, role-filtered counts as other admin items.
do $ownership$
declare
  v_source text := pg_get_functiondef('api_private.compute_admin_navigation_counts()'::regprocedure);
  v_anchor text := $row$('trust', 'user_risk_flags', 'risk flags', 3)$row$;
begin
  if position($row$('ownership', 'listing_owner_claims'$row$ in v_source)=0 then
    if position(v_anchor in v_source)=0 then raise exception 'Navigation count source anchor missing'; end if;
    execute replace(v_source, v_anchor, v_anchor || $row$,
    ('ownership', 'listing_owner_claims', 'ownership claims', 3)$row$);
  end if;
end;
$ownership$;
select api_private.refresh_admin_navigation_counts();

