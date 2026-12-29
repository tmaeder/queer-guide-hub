-- The audience chart limits its own bars. Geography and exports need all sessions.
DO $$
DECLARE
  definition text := pg_get_functiondef('public.umami_dashboard_stats(integer,text,text)'::regprocedure);
  old_group text := $old$SELECT trim(country) AS country, count(*) AS cnt
      FROM sess WHERE country IS NOT NULL
      GROUP BY 1 ORDER BY cnt DESC LIMIT 5$old$;
  new_group text := $new$SELECT coalesce(nullif(trim(country), ''), 'Unknown') AS country, count(*) AS cnt
      FROM sess GROUP BY 1$new$;
BEGIN
  IF strpos(definition, new_group) > 0 THEN RETURN; END IF;
  IF strpos(definition, old_group) = 0 THEN
    RAISE EXCEPTION 'Unexpected website country aggregation';
  END IF;
  definition := replace(definition, old_group, new_group);
  EXECUTE definition;
END;
$$;
