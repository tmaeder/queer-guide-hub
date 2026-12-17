set local lock_timeout = '3s';

-- Fill draft location fields once when an import first enters manual review.
create function api_private.prefill_new_review_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  location jsonb := coalesce(nullif(new.normalized_data->'location', 'null'::jsonb), '{}'::jsonb);
  country_field text := case when location ? 'countryCode' then 'countryCode'
                             when location ? 'country_code' then 'country_code'
                             else 'country' end;
  item_name text;
  country_matches uuid[];
  country_signal_count integer;
  country_id_hint uuid;
  title_country_id uuid;
  city_label text;
  city_signal_count integer;
  marked_city_key text;
  city_match public.cities%rowtype;
  city_match_ids uuid[];
  country_hint_code text;
  patch jsonb;
begin
  if tg_op = 'UPDATE' then
    if old.review_status = 'pending_review' and old.disposition = 'pending' then
      return new;
    end if;
  end if;

  if jsonb_typeof(new.normalized_data) is distinct from 'object'
     or jsonb_typeof(location) <> 'object'
     or (nullif(btrim(location->>'city'), '') is not null
         and nullif(btrim(location->>country_field), '') is not null) then
    return new;
  end if;

  -- Accept common structured source formats without tying the rule to a feed.
  with inputs(data) as (
    values (location), (new.normalized_data), (new.raw_data->'location'),
           (new.raw_data), (new.raw_data->'address')
  ), labels as (
    select distinct lower(btrim(data->>key)) as label
    from inputs cross join unnest(array[
      'country', 'countryCode', 'country_code', 'country_id', 'country_label', 'addressCountry'
    ]) key
    where jsonb_typeof(data->key) = 'string' and nullif(btrim(data->>key), '') is not null
  ), known as (
    select id, lower(name) as name, lower(code) as code from public.countries
  )
  select array_agg(distinct known.id) filter (where known.id is not null), count(distinct labels.label)
  into country_matches, country_signal_count
  from labels left join known on labels.label in (known.name, known.code, known.id::text)
    or known.code = case labels.label
      when 'usa' then 'us' when 'united states of america' then 'us'
      when 'uk' then 'gb' when 'england' then 'gb' when 'scotland' then 'gb'
      when 'wales' then 'gb' when 'northern ireland' then 'gb'
      when 'the netherlands' then 'nl'
    end;

  if cardinality(country_matches) > 1 then
    return new;
  end if;
  country_id_hint := country_matches[1];

  with inputs(data) as (
    values (location), (new.normalized_data), (new.raw_data->'location'),
           (new.raw_data), (new.raw_data->'address')
  )
  select min(btrim(data->>key)), count(distinct public.city_canonical_key(data->>key))
  into city_label, city_signal_count
  from inputs cross join unnest(array['city', 'locality', 'addressLocality']) key
  where jsonb_typeof(data->key) = 'string' and nullif(btrim(data->>key), '') is not null;

  if city_signal_count = 1 and length(city_label) <= 120 then
    select array_agg(distinct c.id) into city_match_ids
    from public.city_aliases a
    join public.cities c on c.id = a.city_id
    where a.alias_key = public.city_canonical_key(city_label)
      and c.duplicate_of_id is null
      and (country_id_hint is null or c.country_id = country_id_hint);
  elsif city_signal_count = 0 then
    item_name := coalesce(nullif(btrim(new.normalized_data->>'name'), ''),
                          nullif(btrim(new.normalized_data->>'title'), ''),
                          nullif(btrim(new.raw_data->>'name'), ''),
                          nullif(btrim(new.raw_data->>'title'), ''));
    if length(item_name) <= 180 then
      -- A full country name after a comma can qualify a title such as "Pride - Paris, France".
      select c.id into title_country_id
      from public.countries c
      where lower(c.name) = lower(btrim(substring(item_name from ',([^,()]+)[)]?$')))
      and length(c.name) > 3
      order by c.id
      limit 1;
      if title_country_id is not null then
        if country_id_hint is not null and country_id_hint <> title_country_id then
          return new;
        end if;
        item_name := btrim(regexp_replace(item_name, ',[^,()]+[)]?$', ''));
      end if;

      marked_city_key := public.city_canonical_key(coalesce(
        substring(item_name from '[(]([^()]+)[)]?$'),
        substring(item_name from '(?i)(?:[[:space:]][–—-][[:space:]]|[[:space:]]in[[:space:]])([^()]+)$')
      ));

      -- Match whole words only. A longer place phrase takes precedence over its
      -- component names (New York over York). Two separate cities stay ambiguous.
      with words as (
        select regexp_split_to_array(btrim(regexp_replace(
          public.immutable_unaccent(item_name), '[^[:alnum:]''-]+', ' ', 'g'
        )), '[[:space:]]+') as tokens
      ), windows as (
        select first_word, last_word, cardinality(tokens) as word_count,
               public.city_canonical_key(array_to_string(tokens[first_word:last_word], ' ')) as key
        from words,
          generate_series(1, cardinality(tokens)) first_word,
          generate_series(first_word, least(first_word + 4, cardinality(tokens))) last_word
      ), matches as materialized (
        select distinct w.first_word, w.last_word, w.word_count, w.key, c.id, c.country_id
        from windows w
        join public.city_aliases a on a.alias_key = w.key
        join public.cities c on c.id = a.city_id
        where c.duplicate_of_id is null
          and length(w.key) >= 4
          and (w.key = marked_city_key or w.key = c.canonical_key or c.population >= 50000)
      ), longest as (
        select m.* from matches m
        where not exists (
          select 1 from matches other
          where other.first_word <= m.first_word and other.last_word >= m.last_word
            and (other.first_word < m.first_word or other.last_word > m.last_word)
        )
      )
      select array_agg(distinct id) filter (where
        (coalesce(country_id_hint, title_country_id) is not null
         and country_id = coalesce(country_id_hint, title_country_id)
         and (key = marked_city_key or first_word = 1 or last_word = word_count))
        or (country_id_hint is null and title_country_id is null and key = marked_city_key)
      ) into city_match_ids
      from longest
      having count(distinct key) = 1;
    end if;
  end if;

  if cardinality(city_match_ids) = 1
     and (country_signal_count = 0 or country_id_hint is not null) then
    select * into city_match from public.cities where id = city_match_ids[1];
  end if;
  select code into country_hint_code from public.countries
  where id = coalesce(country_id_hint, city_match.country_id);

  patch := jsonb_strip_nulls(jsonb_build_object(
    'city', case when nullif(btrim(location->>'city'), '') is null then city_match.name end,
    country_field, case when nullif(btrim(location->>country_field), '') is null
                    then country_hint_code end
  ));
  if patch <> '{}'::jsonb then
    new.normalized_data := jsonb_set(new.normalized_data, '{location}', location || patch);
  end if;
  return new;
end
$$;

revoke all on function api_private.prefill_new_review_location() from public, anon, authenticated;

-- Run after existing ingestion guards can route an item into review or change its type.
create trigger zzzz_prefill_new_review_location
before insert or update on public.ingestion_staging
for each row when (
  new.review_status = 'pending_review'
  and new.disposition = 'pending'
  and new.target_record_id is null
  and new.target_table in ('events', 'venues', 'organizations', 'hotels', 'stays')
)
execute function api_private.prefill_new_review_location();
