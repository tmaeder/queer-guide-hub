-- Observance links follow an event when it is merged into another one.
--
-- run_observance_link demoted 5 auto links to review at 06:15 on 2026-12-19 (Toscana Pride,
-- the UAL Wimbledon life-drawing workshop, Trans Day of Remembrance, the TDoR Silent March,
-- Derbyshire IDAHOBIT). They had been confirmed by 99991797600803 and look like a linker fault.
-- They are not: all five events have since been merged away as duplicates, and the candidate
-- set excludes duplicate_of_id rows, so the demotion step did what its comment says it does
-- ("event merged away as a duplicate"). Keeping them linked would pin a link to a row that
-- no surface renders.
--
-- The fault is one step earlier. A merge moves an event's sources to the surviving event but
-- leaves its observance links on the merged-away row. Four of the five survivors already hold
-- their own link to the same day, so nothing is lost there. The fifth is not covered:
-- Toscana Pride was merged into "Toscana Pride 2027", whose own text never says "Pride Month",
-- so the linker cannot find that link again and the event would drop out of the Pride Month hub.
--
-- This adds a carry step to run_observance_link, run before the demotion:
--   * an auto link on a merged-away event whose survivor already holds a row for that day is
--     dropped: the survivor's row (linked, review, or a human rejection) is the decision;
--   * otherwise a linked auto link moves to the survivor, stamped with carried_from.
-- Human rows are never touched. A survivor that is itself merged away is left alone; the
-- demotion handles it and the next run carries it once the chain is resolved.
--
-- One-shot: the 4 stranded rows whose survivors are already linked are dropped, and the
-- Toscana Pride link is carried to Toscana Pride 2027 as linked. Measured before applying:
-- 4 dropped, 1 carried, 15 confirmed links linked, 0 in review.
--
-- The function is patched in place from pg_get_functiondef, never restated, so later changes
-- to the rest of its body are kept.

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_observance_link(text, timestamptz)'::regprocedure);
  v_needle text := E'  -- demotion: an auto link whose event no longer qualifies';
  v_carry text := $carry$  -- carry: a merge moves an event's sources to the surviving event but leaves its
  -- observance links on the merged-away row, where nothing renders them. A survivor that
  -- already holds a row for the day keeps it and the stranded row goes; otherwise a linked
  -- auto link moves to the survivor. Human rows are never touched.
  if v_mode = 'full' then
    delete from public.event_observances eo
     using public.events e
     where e.id = eo.event_id
       and e.duplicate_of_id is not null
       and eo.method = 'auto'
       and exists (select 1 from public.event_observances k
                   where k.event_id = e.duplicate_of_id and k.observance_id = eo.observance_id);

    with moved as (
      select distinct on (e.duplicate_of_id, eo.observance_id)
             eo.event_id, eo.observance_id, e.duplicate_of_id as keep_id
        from public.event_observances eo
        join public.events e on e.id = eo.event_id
        join public.events k on k.id = e.duplicate_of_id and k.duplicate_of_id is null
       where eo.method = 'auto' and eo.status = 'linked'
       order by e.duplicate_of_id, eo.observance_id, eo.created_at
    )
    update public.event_observances eo
       set event_id = m.keep_id,
           evidence = eo.evidence || jsonb_build_object('carried_from', m.event_id::text),
           updated_at = now()
      from moved m
     where eo.event_id = m.event_id and eo.observance_id = m.observance_id;
  end if;

$carry$;
begin
  if position('carried_from' in v_src) > 0 then
    raise notice 'run_observance_link already carries merged links; skipping the patch';
  else
    if (length(v_src) - length(replace(v_src, v_needle, ''))) / length(v_needle) <> 1 then
      raise exception 'run_observance_link: demotion anchor not found exactly once';
    end if;
    execute replace(v_src, v_needle, v_carry || v_needle);
  end if;
end
$patch$;

-- One-shot: the 5 rows demoted at 06:15. Same rule as the carry step, applied to rows that
-- were already demoted to review.
create temp table _eo_human_before on commit drop as
  select event_id, observance_id, status from public.event_observances where method = 'human';

do $repair$
begin
  perform set_config('app.actor', 'migration:99991797671463_observance_link_carry_merged_links', true);

  -- the carry step's own rule, so P2 holds for whatever merges happen before this applies
  delete from public.event_observances eo
   using public.events e
   where e.id = eo.event_id
     and e.duplicate_of_id is not null
     and eo.method = 'auto'
     and exists (select 1 from public.event_observances k
                 where k.event_id = e.duplicate_of_id and k.observance_id = eo.observance_id);

  update public.event_observances eo
     set event_id = e.duplicate_of_id,
         status = 'linked',
         evidence = (eo.evidence - 'demoted')
                    || jsonb_build_object('carried_from', eo.event_id::text,
                                          'carried_by', 'migration:99991797671463'),
         updated_at = now()
    from public.events e
    join public.events k on k.id = e.duplicate_of_id and k.duplicate_of_id is null
   where e.id = eo.event_id
     and eo.method = 'auto' and eo.status = 'review'
     and eo.evidence ? 'resolved_by' and eo.evidence ? 'demoted'
     and not exists (select 1 from public.event_observances x
                     where x.event_id = e.duplicate_of_id and x.observance_id = eo.observance_id);
end
$repair$;

do $verify$
declare
  v_src text := pg_get_functiondef('public.run_observance_link(text, timestamptz)'::regprocedure);
  v_n int;
begin
  -- P1: the carry step exists and runs before the demotion
  if position('carried_from' in v_src) = 0
     or position('carried_from' in v_src) > position('-- demotion: an auto link' in v_src) then
    raise exception 'P1 failed: run_observance_link has no carry step ahead of the demotion';
  end if;

  -- P2: no auto link is left on a merged-away event whose survivor holds a row for the day
  select count(*) into v_n
    from public.event_observances eo join public.events e on e.id = eo.event_id
   where e.duplicate_of_id is not null and eo.method = 'auto'
     and exists (select 1 from public.event_observances k
                 where k.event_id = e.duplicate_of_id and k.observance_id = eo.observance_id);
  if v_n <> 0 then
    raise exception 'P2 failed: % auto links still stranded on merged-away events', v_n;
  end if;

  -- P3: no link confirmed by 99991797600803 is still sitting in review as demoted
  select count(*) into v_n from public.event_observances
   where evidence ? 'resolved_by' and evidence ? 'demoted' and status = 'review';
  if v_n <> 0 then
    raise exception 'P3 failed: % demoted confirmed links remain in review', v_n;
  end if;

  -- P4: every link this migration carried sits on a live event
  select count(*) into v_n
    from public.event_observances eo join public.events e on e.id = eo.event_id
   where eo.evidence->>'carried_by' = 'migration:99991797671463' and e.duplicate_of_id is not null;
  if v_n <> 0 then
    raise exception 'P4 failed: % carried links point at a merged-away event', v_n;
  end if;

  -- P5: no human row moved, changed or disappeared
  select count(*) into v_n
    from (select event_id, observance_id, status from pg_temp._eo_human_before
          except
          select event_id, observance_id, status from public.event_observances where method = 'human') x;
  if v_n <> 0 then
    raise exception 'P5 failed: % human rows changed', v_n;
  end if;
end
$verify$;
