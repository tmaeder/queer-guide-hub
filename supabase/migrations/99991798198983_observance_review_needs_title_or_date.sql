-- observance linker: a description-only mention with no date signal is not a review item.
--
-- Measured 2026-12-25: 151 of 156 open observance-review rows had no title term AND no
-- date signal (65 "Pride Month" in July-December news, a drag star's coming-out tagged
-- Transgender Day of Remembrance, ...). The description names the day, but nothing ties
-- the event or article to the day itself, so a reviewer can only reject them. The rule the
-- observance docs already state is: title+date -> auto, a dated description mention ->
-- auto or review, date only -> nothing. A description mention with no date is now treated
-- the same way as "date only": no row at all.
--
-- 1. Both linkers insert only candidates with a title term or a date signal.
-- 2. The existing rows of that shape are closed as 'rejected' (method stays 'auto'). The
--    upsert only updates rows still in 'review' and the demotion only touches 'linked',
--    so a rejected row is a tombstone and is never re-proposed.
--
-- Month-long observances (Pride Month: rule 'month', June, window 0/0) already respect
-- their window: every open Pride Month row outside June carries date_signal=false, and the
-- one June 2027 event carries true. Nothing to change there.

do $patch$
declare
  v_def text;
  v_code text;
  v_from text;
  v_to text;
begin
  -- events
  v_def := pg_get_functiondef('public.run_observance_link(text,timestamptz)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.run_observance_link(text,timestamptz)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_from := E'  from pg_temp._obs_s s\n  on conflict (event_id, observance_id)';
  v_to := E'  from pg_temp._obs_s s\n  where s.title_term is not null or coalesce(s.date_sig, false)\n  on conflict (event_id, observance_id)';
  if position('where s.title_term is not null or coalesce(s.date_sig, false)' in v_code) = 0 then
    if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'observance_link patch: insert anchor does not match exactly once';
    end if;
    execute replace(v_def, v_from, v_to);
  end if;

  -- news
  v_def := pg_get_functiondef('public.run_observance_news_link(text,timestamptz)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.run_observance_news_link(text,timestamptz)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_from := E'  from pg_temp._obs_n s\n  on conflict (article_id, observance_id)';
  v_to := E'  from pg_temp._obs_n s\n  where s.title_term is not null or coalesce(s.date_sig, false)\n  on conflict (article_id, observance_id)';
  if position('where s.title_term is not null or coalesce(s.date_sig, false)' in v_code) = 0 then
    if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'observance_news_link patch: insert anchor does not match exactly once';
    end if;
    execute replace(v_def, v_from, v_to);
  end if;
end
$patch$;

update public.event_observances
   set status = 'rejected',
       evidence = evidence || jsonb_build_object('closed_by', 'migration:99991798198983',
                                                 'closed_reason', 'description_only_no_date'),
       updated_at = now()
 where status = 'review' and method = 'auto'
   and evidence->>'title_term' is null
   and not coalesce((evidence->>'date_signal')::boolean, false);

update public.news_observances
   set status = 'rejected',
       evidence = evidence || jsonb_build_object('closed_by', 'migration:99991798198983',
                                                 'closed_reason', 'description_only_no_date'),
       updated_at = now()
 where status = 'review' and method = 'auto'
   and evidence->>'title_term' is null
   and not coalesce((evidence->>'date_signal')::boolean, false);

do $verify$
declare
  v_bad int;
begin
  if position('where s.title_term is not null or coalesce(s.date_sig, false)'
              in regexp_replace(pg_get_functiondef('public.run_observance_link(text,timestamptz)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('where s.title_term is not null or coalesce(s.date_sig, false)'
              in regexp_replace(pg_get_functiondef('public.run_observance_news_link(text,timestamptz)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'observance review: a linker still inserts undated description-only matches';
  end if;

  select count(*) into v_bad
    from (select evidence from public.event_observances where status = 'review' and method = 'auto'
          union all
          select evidence from public.news_observances where status = 'review' and method = 'auto') r
   where r.evidence->>'title_term' is null
     and not coalesce((r.evidence->>'date_signal')::boolean, false);
  if v_bad <> 0 then
    raise exception 'observance review: % undated description-only rows still open', v_bad;
  end if;
end
$verify$;
