-- logo_platform_signals: one pass per table, and candidate host x domain pairs found by a
-- hash join instead of testing every host against every vocabulary row.
--
-- In health_signal_snapshot_refresh's rotation this probe never finished inside 300 s
-- (35 timed-out runs in 3 days, no snapshot ever stored). It scanned venues three times
-- and events twice, computed logo_mark_sha256 for every venue and event (222k rows, most
-- without a logo), and tested each of ~8.5k distinct hosts against all 84 platform domains
-- row by row (720k predicate calls, ~10 s on its own).
--
-- Now: rows with a logo are read once per table with host and sha computed once.
-- A host can only match a domain whose value is one of its labels (label mode) or one of
-- its dot-aligned suffixes (suffix mode), so those are generated per distinct host and
-- equi-joined to the vocabulary. logo_platform_domain_matches() still decides every
-- candidate pair, so the match rule stays defined in one place; the join only narrows
-- the pairs it is asked about.
-- ponytail: a domain value containing LIKE wildcards (_ or %) could match in suffix mode
-- without being a literal suffix, and the prefilter would miss it; none exist.

create or replace function public.logo_platform_signals()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_vocab int;
  v_denied_vocab int;
  v_rows jsonb;
  v_denied jsonb;
  v_shared jsonb;
begin
  select count(*) into v_vocab from public.logo_platform_domains;
  select count(*) into v_denied_vocab from public.logo_denied_marks;

  with l as materialized (
    select 'venues'::text as t, public.website_host(website) as host, logo_url,
           public.logo_mark_sha256(logo_url) as sha,
           (duplicate_of_id is null and website is not null) as shared_ok
      from public.venues where logo_url is not null
    union all
    select 'events', public.website_host(website), logo_url, public.logo_mark_sha256(logo_url), false
      from public.events where logo_url is not null
    union all
    select 'organizations', public.website_host(website), logo_url, null, false
      from public.organizations where logo_url is not null
  ),
  hosts as (
    select distinct host, string_to_array(host, '.') as parts from l where host is not null
  ),
  keys as (
    -- every label, and every dot-aligned suffix (i = 1 is the host itself)
    select h.host, p.part as k from hosts h cross join lateral unnest(h.parts) p(part)
    union
    select h.host, array_to_string(h.parts[i:], '.')
      from hosts h cross join lateral generate_series(1, cardinality(h.parts)) i
  ),
  plat as materialized (
    select distinct k.host
      from keys k
      join public.logo_platform_domains d on d.value = k.k
     where public.logo_platform_domain_matches(k.host, d.match_mode, d.value)
  )
  select
    (select jsonb_object_agg(s.t, s.n) from (
       select l.t, count(*) filter (where l.host in (select host from plat)) n
         from l group by l.t) s),
    (select jsonb_object_agg(s.t, s.n) from (
       select l.t, count(*) filter (where l.sha in (select sha256 from public.logo_denied_marks)) n
         from l where l.t <> 'organizations' group by l.t) s),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'venues', g.n, 'domains', g.regdoms, 'example_host', g.ex, 'mark', g.mark) order by g.n desc), '[]'::jsonb)
       from (
         select count(*) n,
                count(distinct (string_to_array(v.host, '.'))[array_length(string_to_array(v.host, '.'), 1) - 1]
                      || '.' || (string_to_array(v.host, '.'))[array_length(string_to_array(v.host, '.'), 1)]) regdoms,
                min(v.host) ex,
                -- The hash is reported so the fix is mechanical: look at the image,
                -- then insert this value into logo_denied_marks.
                min(v.sha) mark
           from l v
          where v.t = 'venues' and v.shared_ok
            and (v.host is null or v.host not in (select host from plat))
          group by v.logo_url
         having count(distinct (string_to_array(v.host, '.'))[array_length(string_to_array(v.host, '.'), 1) - 1]
                      || '.' || (string_to_array(v.host, '.'))[array_length(string_to_array(v.host, '.'), 1)]) >= 4
       ) g)
    into v_rows, v_denied, v_shared;

  return jsonb_build_object(
    'probe_ok', true,
    'vocabulary_size', v_vocab,
    'denied_mark_vocabulary_size', v_denied_vocab,
    'platform_logo_rows', coalesce(v_rows, '{}'::jsonb),
    'denied_mark_rows', coalesce(v_denied, '{}'::jsonb),
    'unknown_platform_groups', v_shared
  );
end
$function$;

revoke all on function public.logo_platform_signals() from public, anon, authenticated;
grant execute on function public.logo_platform_signals() to service_role;

do $verify$
begin
  if position('logo_platform_domain_matches(k.host' in regexp_replace(pg_get_functiondef('public.logo_platform_signals()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'logo_platform_signals does not confirm pairs with logo_platform_domain_matches';
  end if;
  if has_function_privilege('anon', 'public.logo_platform_signals()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.logo_platform_signals()', 'EXECUTE') then
    raise exception 'logo_platform_signals is executable by anon or authenticated';
  end if;
end
$verify$;
