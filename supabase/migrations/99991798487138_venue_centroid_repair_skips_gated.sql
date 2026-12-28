-- venue_centroid_repair clears coordinates that equal the city centre, because
-- for an ordinary venue they are a failed geocode. For a gated venue they are
-- deliberate: protect_gated_location stores the city centre in place of the
-- precise position. Nearly every row the repair would pick today is gated, so
-- it would take them off the map. It now leaves gated venues alone.
-- The automation stays paused; this file changes no enabled flag.

set local lock_timeout = '10s';

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_venue_centroid_repair(integer)'::regprocedure);
  v_from constant text := $a$      AND v.duplicate_of_id IS NULL
$a$;
  v_to constant text := $a$      AND v.duplicate_of_id IS NULL
      AND v.safety_gated IS NOT TRUE
$a$;
begin
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'run_venue_centroid_repair: anchor not found exactly once';
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

do $verify$
begin
  if position('AND v.safety_gated IS NOT TRUE' in
       regexp_replace(pg_get_functiondef('public.run_venue_centroid_repair(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'venue_centroid_repair still picks gated venues';
  end if;
end
$verify$;
