-- search_detect_city: decide, without an LLM, whether a search names a city
-- that the results should be restricted to.
--
-- WHY. "Gay Sauna belfast" showed "823 Venues" while Belfast holds exactly one
-- sauna. search_hybrid already recognises the city (its `qcity` CTE), but only
-- uses it to BOOST in-city rows; the keyword arm still matches "gay" AND
-- "sauna" worldwide, the vector arm admits 200 neighbours from anywhere, and
-- `total` is count(*) over all of it. The Worker can turn a city into a hard
-- filter (p_filters.city), but only when the LLM query rewrite returns one,
-- and that rewrite is skipped for English queries of 3+ words and misses its
-- budget on every first-time query. So the filter almost never fired.
--
-- WHAT. Returns the city title when ALL of these hold, else NULL:
--   1. a city document's title equals a contiguous run of query words
--      (case and accents ignored, punctuation stripped), the same match
--      search_hybrid's qcity uses, on the same expression index;
--   2. that run ENDS the query or directly FOLLOWS a connector ("in", "im",
--      "à", ...). This is stricter than qcity on purpose: qcity only boosts,
--      a filter removes everything else. Without it "nice bar" would filter
--      to Nice and "bath house" to Bath;
--   3. the city holds >= 10 venues (qcity's bar, capped count);
--   4. at least one word that is neither the city nor a connector is left.
--      A bare place query ("berlin", "in berlin") is not filtered, so the
--      city page, news and marketplace rows titled Berlin stay reachable.
--      The Worker's cityFilterApplies() applies the same rule to the LLM city;
--      the connector list below must match CITY_CONNECTORS in
--      workers/search-proxy/src/queryPrep.ts (checked by its test).
--
-- The longest matching title wins ("new york" over "york").
--
-- Executable by service_role only: the Worker calls it with the service key.

create or replace function public.search_detect_city(p_query text)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  with conn as (
    select array[
      'in','at','near','around','of','the','city',
      'im','der','bei','nahe','stadt',
      'en','à','a','de','du','la','le','el',
      'di','nel','nella','em','no','na'
    ]::text[] c
  ),
  toks as (
    select coalesce(
      regexp_split_to_array(
        btrim(regexp_replace(
          lower(public.immutable_unaccent(coalesce(p_query, ''))),
          '[^[:alnum:][:space:]''-]', ' ', 'g')),
        '\s+'),
      '{}'::text[]) arr
  ),
  win as (
    select array_to_string(t.arr[i:j], ' ') ng, i, j, t.arr
    from toks t, conn,
         generate_series(1, coalesce(array_length(t.arr, 1), 0)) i,
         generate_series(i, least(i + 5, array_length(t.arr, 1))) j
    where t.arr[1] <> ''
      and (j = array_length(t.arr, 1)
           or (i > 1 and lower(public.immutable_unaccent(t.arr[i - 1])) = any(conn.c)))
  ),
  cand as (
    select c.title, w.arr, w.i, w.j
    from public.search_documents c
    join win w on lower(public.immutable_unaccent(c.title)) = w.ng
    where c.entity_type = 'city'
      and c.title is not null
      and length(c.title) >= 4
      and lower(public.immutable_unaccent(c.title)) = any(array(select ng from win))
    -- Resolve the full title before testing for a topic. Otherwise a bare
    -- "New York" can fall through to "York" with "New" counted as the topic.
    order by length(w.ng) desc, c.title
    limit 1
  )
  select cand.title
  from cand cross join conn
  where exists (
    select 1
    from generate_subscripts(cand.arr, 1) k
    where (k < cand.i or k > cand.j)
      and not (cand.arr[k] = any(conn.c))
  )
  and (
    select count(*)
    from (
      select 1 from public.search_documents v
      where v.entity_type = 'venue' and lower(v.city) = lower(cand.title)
      limit 10
    ) x
  ) >= 10
$fn$;

revoke all on function public.search_detect_city(text) from public, anon, authenticated;
grant execute on function public.search_detect_city(text) to service_role;

comment on function public.search_detect_city(text) is
  'City named in a search query that the results should be restricted to, or NULL. '
  'See migration 99991797493321. Called by workers/search-proxy.';

do $verify$
declare v text;
begin
  -- Behaviour checks that do not depend on corpus contents.
  if public.search_detect_city('') is not null then
    raise exception 'search_detect_city: empty query must return NULL';
  end if;
  if public.search_detect_city('sauna') is not null then
    raise exception 'search_detect_city: a query without a city must return NULL';
  end if;
  if exists (select 1 from public.search_documents where entity_type = 'city' and title = 'New York')
     and (public.search_detect_city('new york') is not null
          or public.search_detect_city('in new york') is not null) then
    raise exception 'search_detect_city: a bare multiword city must not match a shorter city';
  end if;
  -- Corpus-dependent checks only where the corpus is present (a rebuild from
  -- zero has no search_documents rows).
  if exists (select 1 from public.search_documents where entity_type = 'city' and title = 'Berlin')
     and (select count(*) from (select 1 from public.search_documents
          where entity_type = 'venue' and lower(city) = 'berlin' limit 10) x) >= 10 then
    v := public.search_detect_city('gay bar berlin');
    if v is distinct from 'Berlin' then
      raise exception 'search_detect_city(gay bar berlin) = %, expected Berlin', v;
    end if;
    v := public.search_detect_city('bars in Berlin');
    if v is distinct from 'Berlin' then
      raise exception 'search_detect_city(bars in Berlin) = %, expected Berlin', v;
    end if;
    if public.search_detect_city('berlin') is not null
       or public.search_detect_city('in berlin') is not null then
      raise exception 'search_detect_city: a bare city query must return NULL';
    end if;
    if public.search_detect_city('berlin wall history') is not null then
      raise exception 'search_detect_city: a city that neither ends the query nor follows a connector must return NULL';
    end if;
  end if;
end
$verify$;
