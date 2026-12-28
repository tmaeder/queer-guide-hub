-- Repairs found while checking the automations that auto-paused in December.
--
-- 1. The nightly marketplace duplicate check compares titles with every sign
--    removed, so "Viper N" and "Viper N+" (two products, two product pages)
--    were the same title and merged. A plus sign now counts as the word "plus".
-- 2. venue_centroid_repair stopped at the first venue whose country text and
--    linked country disagree, because the venue country check refuses any write
--    to such a row. It now skips those rows; they need a corrected city first.
-- 3. contact_url_normalizer started every minute while a run took 74 seconds on
--    average. It gets every second minute and half the batch. It stays paused:
--    this file changes no enabled flag.

set local lock_timeout = '10s';

create or replace function api_private.marketplace_title_key(p_title text)
returns text
language sql
immutable
parallel safe
set search_path to ''
as $function$
  select public.dedup_despace(replace(coalesce(p_title, ''), '+', ' plus '))
$function$;

revoke all on function api_private.marketplace_title_key(text) from public, anon, authenticated;
grant execute on function api_private.marketplace_title_key(text) to service_role;

do $patch$
declare
  v_src text;
  v_from text;
  v_to text;
begin
  v_src := pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure);
  v_from := $a$select id, title, merchant_domain,
             public.dedup_despace(title) dsp,$a$;
  v_to := $a$select id, title, merchant_domain,
             api_private.marketplace_title_key(title) dsp,$a$;
  if position(v_to in v_src) = 0 then
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'run_dedup_truth_sweep: marketplace title key not found exactly once';
    end if;
    execute replace(v_src, v_from, v_to);
  end if;

  v_src := pg_get_functiondef('api_private.find_marketplace_fuzzy_duplicate_clusters(integer)'::regprocedure);
  v_from := $a$public.dedup_despace(title) dsp,$a$;
  v_to := $a$api_private.marketplace_title_key(title) dsp,$a$;
  if position(v_to in v_src) = 0 then
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'find_marketplace_fuzzy_duplicate_clusters: title key not found exactly once';
    end if;
    execute replace(v_src, v_from, v_to);
  end if;

  v_src := pg_get_functiondef('public.run_venue_centroid_repair(integer)'::regprocedure);
  v_from := $a$      AND v.duplicate_of_id IS NULL
$a$;
  v_to := $a$      AND v.duplicate_of_id IS NULL
      -- a write to a row whose countries disagree is refused and ends the batch
      AND (v.country_id IS NULL OR nullif(btrim(v.country), '') IS NULL
           OR coalesce(public.geo_countries_equivalent(upper(btrim(v.country)),
                (SELECT co.code FROM public.countries co WHERE co.id = v.country_id)), false))
$a$;
  if position(v_to in v_src) = 0 then
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'run_venue_centroid_repair: anchor not found exactly once';
    end if;
    execute replace(v_src, v_from, v_to);
  end if;
end
$patch$;

update public.admin_automations
   set schedule = '*/2 * * * *',
       action = jsonb_set(
         jsonb_set(action, '{schedule}', '"*/2 * * * *"'),
         '{command}', to_jsonb(replace(action ->> 'command', '{"batch_size":200}', '{"batch_size":100}')))
 where slug = 'contact_url_normalizer'
   and action ->> 'command' is not null;

do $verify$
declare
  v_src text;
begin
  if api_private.marketplace_title_key('Viper N+ Kit') = api_private.marketplace_title_key('Viper N Kit')
     or api_private.marketplace_title_key('Viper N+ Kit') <> api_private.marketplace_title_key('Viper N Plus Kit')
     or api_private.marketplace_title_key('Pride-Pin') <> api_private.marketplace_title_key('pride pin') then
    raise exception 'P1: the marketplace title key does not keep a plus sign apart';
  end if;

  if position('api_private.marketplace_title_key(title) dsp' in
       pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure)) = 0
     or position('api_private.marketplace_title_key(title) dsp' in
       pg_get_functiondef('api_private.find_marketplace_fuzzy_duplicate_clusters(integer)'::regprocedure)) = 0 then
    raise exception 'P2: a marketplace duplicate check still drops the plus sign';
  end if;

  v_src := pg_get_functiondef('public.run_venue_centroid_repair(integer)'::regprocedure);
  if position('geo_countries_equivalent(upper(btrim(v.country))' in v_src) = 0 then
    raise exception 'P3: venue_centroid_repair does not skip rows with conflicting countries';
  end if;

  if has_function_privilege('anon', 'api_private.marketplace_title_key(text)', 'execute') then
    raise exception 'P4: marketplace_title_key is open to anon';
  end if;
end
$verify$;
