-- event_quality_scan: remove a ~10 s fixed cost from every run and most of
-- the per-event planning cost. Results are unchanged.
--
-- Measured on prod 2026-12-07 (after 99991796678824):
--
-- 1. api_private.resolve_obsolete_event_image_issues runs on every tick and
--    took 10.8 s live (86,090 buffers) to resolve 0 issues. It probed
--    event_image_quality_observations once for each of the 15,580 open image
--    issues before comparing the issue URL with the event's primary image,
--    which rules out all of them. The observation check now runs after the
--    URL comparison, as a join filter, so it is only evaluated for issues
--    whose URL is no longer the primary image: 25,169 buffers, 0 probes.
--    The dry run skips this function, which is why a dry run took 0.6 s.
--
-- 2. event_quality_findings costs 0.2-1 s per event, mostly planning.
--    For an event with a named but unlinked venue (about 1 in 4), four
--    helpers are called; each is a SQL function with a SET clause, so it is
--    re-planned on every call, and each plans a large EXISTS that its own
--    guard (data_source / provenance contract) almost never lets run:
--    multiple_venues 180-480 ms, ticketmaster 340-450 ms, park 80 ms,
--    nonfixed 70 ms. They become plpgsql with the guard as an IF, so the
--    EXISTS is only planned when the guard holds. event_quality_findings
--    itself (25 arms, re-planned each call, ~70-300 ms) becomes plpgsql
--    RETURN QUERY so its plan is cached for the rest of the cron session.
--
-- Results are identical: CASE WHEN g THEN x ELSE false END and
-- IF g THEN RETURN x ELSE RETURN false both give false when g is false or
-- null. Checked on prod in a rolled-back transaction: the sweep resolved the
-- same issue ids before and after for scopes all/current/historical at batch
-- 100 and 7 (40 events given a new primary image); the four helpers agreed on
-- 139 events (6/14/17/5 true); findings agreed on 40 events (19.3 s -> 4.9 s).
--
-- Not changed: the full ('all') selector reads events (18,920 buffers),
-- event_quality_issues (15,650) and event_quality_current (2,929) in full.
-- Covering indexes for an index-only plan were tried on prod and read more
-- (57,000 buffers): the visibility maps of events and event_quality_issues
-- are mostly stale, so every row cost a heap fetch. Both were dropped.
--
-- Functions are patched in place (exact anchor counts) rather than restated;
-- a function whose anchors no longer match is left unchanged with a notice.
-- functiondef-assert-ok: the patch counts anchors in the raw definition it
-- rewrites; every presence check runs on a comment-stripped copy.

do $patch$
declare
  v_specs jsonb := $j$[
    {"sig": "api_private.resolve_obsolete_event_image_issues(integer,text,boolean)", "pairs": [
      ["   and exists(select 1 from public.event_quality_issues i\n    join public.event_image_quality_observations observed on observed.event_id=i.event_id and observed.image_url=i.evidence->>'url'\n    where i.event_id=e.id and",
       "   and exists(select 1 from public.event_quality_issues i\n    where i.event_id=e.id and", 1],
      ["     and(i.evidence->>'url')is distinct from e.images[1])\n  order by e.id",
       "     and(i.evidence->>'url')is distinct from e.images[1]\n     and exists(select 1 from public.event_image_quality_observations observed\n      where observed.event_id=e.id and observed.image_url=i.evidence->>'url' offset 0))\n  order by e.id", 1]]},
    {"sig": "api_private.event_source_confirms_ticketmaster_location(uuid,text,text,text,text)", "pairs": [
      [" LANGUAGE sql\n", " LANGUAGE plpgsql\n", 1],
      ["\n  select case when p_source='ticketmaster'", "\nbegin\n  if p_source='ticketmaster'", 1],
      ["\n  then exists (\n", "\n  then return exists (\n", 1],
      ["\n  ) else false end;\n", "\n  ); else return false; end if;\nend;\n", 1]]},
    {"sig": "api_private.event_source_confirms_park_location(uuid,text,text,text,text)", "pairs": [
      [" LANGUAGE sql\n", " LANGUAGE plpgsql\n", 1],
      ["\n  select case when p_source='siegessaeule'", "\nbegin\n  if p_source='siegessaeule'", 1],
      ["\n  then exists (\n", "\n  then return exists (\n", 1],
      ["\n  ) else false end;\n", "\n  ); else return false; end if;\nend;\n", 1]]},
    {"sig": "api_private.event_has_verified_nonfixed_location(uuid,jsonb)", "pairs": [
      [" LANGUAGE sql\n", " LANGUAGE plpgsql\n", 1],
      ["\n  select case when p_provenance#>>", "\nbegin\n  if p_provenance#>>", 1],
      ["\n  then exists (\n", "\n  then return exists (\n", 1],
      ["\n  ) else false end;\n", "\n  ); else return false; end if;\nend;\n", 1]]},
    {"sig": "api_private.event_source_lists_multiple_venues(uuid,text,text,text,text)", "pairs": [
      [" LANGUAGE sql\n", " LANGUAGE plpgsql\n", 1],
      ["\n select case when p_source='haz-ch'", "\nbegin\n if p_source='haz-ch'", 1],
      ["\n then exists(", "\n then return exists(", 3],
      ["\n ) when p_source='gayout'", "\n ); elsif p_source='gayout'", 2],
      ["\n ) else false end;\n", "\n ); else return false; end if;\nend;\n", 1]]},
    {"sig": "public.event_quality_findings(uuid)", "pairs": [
      [" LANGUAGE sql\n", " LANGUAGE plpgsql\n", 1],
      ["AS $function$\n  with e as (", "AS $function$\n#variable_conflict use_column\nbegin\n  return query\n  with e as (", 1],
      ["  select dimension::text,issue_code::text,severity::text,evidence from findings\n$function$",
       "  select dimension::text,issue_code::text,severity::text,evidence from findings;\nend;\n$function$", 1]]}
  ]$j$;
  v_spec jsonb;
  v_pair jsonb;
  v_sig regprocedure;
  v_def text;
  v_from text;
  v_count int;
  v_code text;
  v_ok boolean;
  v_done text[] := '{}';
begin
  for v_spec in select * from jsonb_array_elements(v_specs) loop
    v_sig := to_regprocedure(v_spec->>'sig');
    if v_sig is null then
      raise notice 'event_quality_scan_fixed_cost: % absent, skipped', v_spec->>'sig';
      continue;
    end if;
    v_def := pg_get_functiondef(v_sig);
    v_code := regexp_replace(pg_get_functiondef(v_sig), '--[^\n]*', '', 'g');
    if strpos(v_code, 'offset 0))') > 0
       or (strpos(v_code, ' LANGUAGE plpgsql') > 0 and v_spec->>'sig' not like '%resolve_obsolete%') then
      raise notice 'event_quality_scan_fixed_cost: % already patched, skipped', v_spec->>'sig';
      continue;
    end if;
    v_ok := true;
    for v_pair in select * from jsonb_array_elements(v_spec->'pairs') loop
      v_from := v_pair->>0;
      v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
      if v_count <> (v_pair->>2)::int then
        -- Changed since this was written: leave it alone rather than abort db push.
        raise notice 'event_quality_scan_fixed_cost: % anchor % found % times, skipped', v_spec->>'sig', left(v_from, 60), v_count;
        v_ok := false;
        exit;
      end if;
      v_def := replace(v_def, v_from, v_pair->>1);
    end loop;
    if v_ok then
      execute v_def;
      v_done := v_done || (v_spec->>'sig');
    end if;
  end loop;
  perform set_config('event_quality_scan_fixed_cost.patched', array_to_string(v_done, ';'), true);
end
$patch$;

do $verify$
declare
  v_patched text[] := string_to_array(nullif(current_setting('event_quality_scan_fixed_cost.patched', true), ''), ';');
  v_sig text;
  v_code text;
  v_id uuid;
  v_n int;
begin
  foreach v_sig in array coalesce(v_patched, '{}') loop
    v_code := regexp_replace(pg_get_functiondef(v_sig::regprocedure), '--[^\n]*', '', 'g');
    if v_sig like '%resolve_obsolete%' then
      if strpos(v_code, 'observed.event_id=e.id and observed.image_url=i.evidence->>''url'' offset 0') = 0
         or v_code ~ 'observed\.event_id=i\.event_id and observed\.image_url=i\.evidence->>''url''\s+where i\.event_id=e\.id' then
        raise exception 'event_quality_scan_fixed_cost: sweep patch not present';
      end if;
    elsif strpos(v_code, ' LANGUAGE plpgsql') = 0 or strpos(v_code, 'return ') = 0 then
      raise exception 'event_quality_scan_fixed_cost: % not rewritten', v_sig;
    end if;
  end loop;

  -- The rewritten functions must still run end to end, including the guarded
  -- EXISTS branches (all args satisfy their guards; the event does not match).
  select e.id into v_id from public.events e
   where e.duplicate_of_id is null and nullif(btrim(e.venue_name), '') is not null
     and e.venue_id is null and e.city_id is not null
   limit 1;
  if v_id is not null and to_regprocedure('public.event_quality_findings(uuid)') is not null then
    select count(*) into v_n from public.event_quality_findings(v_id);
    perform api_private.event_source_lists_multiple_venues(v_id, 'gayout', 'x/mega-events/y', 'Various venues', null);
    perform api_private.event_source_lists_multiple_venues(v_id, 'haz-ch', 'bi-gruppe-1', 'Gleis', null);
    perform api_private.event_source_lists_multiple_venues(v_id, 'gayout', 'x/y', 'Multiple venues', null);
    perform api_private.event_source_confirms_ticketmaster_location(v_id, 'ticketmaster', 'abc', 'Some Venue', '1 Main St');
    perform api_private.event_source_confirms_park_location(v_id, 'siegessaeule', 'mix/amazonen-cruising/2026-01-01/19:00', 'Tiergarten', null);
    perform api_private.event_has_verified_nonfixed_location(v_id, '{"venue_scope":{"contract":"organizer_venue_scope.v1","scope":"multi_site"}}');
  end if;
end
$verify$;
