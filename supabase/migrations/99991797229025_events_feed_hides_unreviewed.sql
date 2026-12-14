-- The events feed hides events held for review, rejected or archived.
--
-- /events reads either search_events (city, date or search filters) or a
-- direct PostgREST query (src/hooks/useEvents.tsx). Neither looked at
-- review_status, so on 2026-12-13 the feed listed 22 upcoming events that
-- were never approved: 20 'pending' (UK prides published as "(Date TBC)")
-- and 2 'rejected' ("Out! Raleigh Pride", "Pride at the Beach"). Site
-- search already excludes these states (99991796219881); this applies the
-- same rule to search_events. The direct query gets it in the hook.
--
-- Patched from pg_get_functiondef with an exactly-once anchor, so the rest
-- of the body cannot drift.

begin;

do $patch$
declare
  v_fn   regprocedure := 'public.search_events(text,text,timestamptz,timestamptz,text[],text[],text[],text,boolean,integer,integer,uuid,uuid)'::regprocedure;
  v_src  text := pg_get_functiondef(v_fn);
  v_from text := 'where e.status = ''active''';
  v_to   text := 'where e.status = ''active''
      and coalesce(e.review_status, ''approved'') not in (''rejected'', ''archived'', ''pending'', ''pending_review'')';
  v_n    int;
begin
  if position('e.review_status' in v_src) > 0 then
    raise notice 'search_events already filters review_status; patch skipped';
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
  if v_n <> 1 then
    raise exception 'search_events patch: anchor found % times, expected 1', v_n;
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

do $verify$
declare
  v_bad int;
begin
  if position('e.review_status' in regexp_replace(pg_get_functiondef(
       'public.search_events(text,text,timestamptz,timestamptz,text[],text[],text[],text,boolean,integer,integer,uuid,uuid)'::regprocedure),
       '--[^\n]*', '', 'g')) = 0 then
    raise exception 'search_events does not filter review_status';
  end if;
  select count(*) into v_bad
  from public.search_events(p_include_past => false, p_limit => 1000) r
  where coalesce(r.event->>'review_status', 'approved') in ('rejected', 'archived', 'pending', 'pending_review');
  if v_bad <> 0 then
    raise exception 'search_events still returns % unreviewed events', v_bad;
  end if;
  -- positive control: the feed is not empty
  if not exists (select 1 from public.search_events(p_include_past => false, p_limit => 1)) then
    raise exception 'search_events returns nothing after the patch';
  end if;
end
$verify$;

commit;
