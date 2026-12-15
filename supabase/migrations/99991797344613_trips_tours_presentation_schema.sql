begin;
set local lock_timeout = '30s';
alter table public.tour_departures
  add column image_url text check (image_url ~ '^https://[^[:space:]]+$'),
  add column image_metadata jsonb check (jsonb_typeof(image_metadata) = 'object'),
  add column title_i18n jsonb not null default '{}' check (jsonb_typeof(title_i18n) = 'object'),
  add column description text not null default '',
  add column description_i18n jsonb not null default '{}' check (jsonb_typeof(description_i18n) = 'object');
comment on column public.tour_departures.image_metadata is 'Photo provenance, credit and license. kind distinguishes operator trip photos from geographical destination fallbacks.';
CREATE OR REPLACE FUNCTION public.merge_i18n_translation(p_table text, p_id uuid, p_field text, p_locale text, p_value text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_col text;
  v_n   int;
begin
  if not exists (
    select 1
      from (values
        ('unified_tags', 'name'), ('unified_tags', 'description'),
        ('venues', 'name'), ('venues', 'description'),
        ('personalities', 'name'), ('personalities', 'description'),
        ('queer_villages', 'name'), ('queer_villages', 'description'),
        ('hotels', 'name'), ('hotels', 'description'),
        ('cities', 'name'), ('cities', 'description'),
        ('countries', 'name'), ('countries', 'description'),
        ('events', 'title'), ('events', 'description'),
        ('tour_departures', 'title'), ('tour_departures', 'description'),
        ('news_articles', 'title'),
        ('marketplace_listings', 'title'), ('marketplace_listings', 'description')
      ) as a(tbl, fld)
     where a.tbl = p_table and a.fld = p_field
  ) then
    raise exception 'merge_i18n_translation: % does not support i18n field %', p_table, p_field
      using errcode = '22023';
  end if;

  if p_locale is null or p_locale !~ '^[a-z]{2}(-[A-Za-z]{2,4})?$' then
    raise exception 'merge_i18n_translation: invalid locale %', coalesce(p_locale, '<null>')
      using errcode = '22023';
  end if;

  if p_id is null or p_value is null then
    raise exception 'merge_i18n_translation: id and value are required' using errcode = '22023';
  end if;

  v_col := p_field || '_i18n';

  -- A non-object value in the column is not a translation map; start from an empty one.
  execute format(
    'update public.%1$I
        set %2$I = case when jsonb_typeof(%2$I) = ''object'' then %2$I else ''{}''::jsonb end
                   || jsonb_build_object($1::text, $2::text)
      where id = $3
        and (%2$I ->> $1) is distinct from $2',
    p_table, v_col)
  using p_locale, p_value, p_id;
  get diagnostics v_n = row_count;

  if v_n = 1 then
    return 'applied';
  end if;

  execute format('select count(*) from public.%I where id = $1', p_table) into v_n using p_id;
  return case when v_n = 1 then 'unchanged' else 'not_found' end;
end
$function$;

-- Identical provider descriptions/departure titles share a translation; no repeat model calls.
create function public.reuse_tour_translations(p_field text,p_locale text)
returns integer language plpgsql security invoker set search_path = '' as $fn$
declare changed integer;
begin
 if p_field not in ('title','description') or p_locale !~ '^[a-z]{2}$' then
  raise exception 'Invalid tour translation field or locale' using errcode='22023';
 end if;
 execute format('with translated as (
   select distinct on (%1$I) %1$I as source, %2$I ->> $1 as value
   from public.tour_departures where nullif(%2$I ->> $1, '''') is not null
   order by %1$I, updated_at desc, id
 ) update public.tour_departures t set %2$I=t.%2$I || jsonb_build_object($1::text,k.value)
 from translated k where t.%1$I=k.source and nullif(t.%2$I ->> $1, '''') is null',p_field,p_field || '_i18n') using p_locale;
 get diagnostics changed = row_count;
 return changed;
end;
$fn$;
revoke all on function public.reuse_tour_translations(text,text) from public,anon,authenticated;
grant execute on function public.reuse_tour_translations(text,text) to service_role;
CREATE OR REPLACE FUNCTION public.list_tours(p_filters jsonb DEFAULT '{}'::jsonb, p_today date DEFAULT CURRENT_DATE, p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
with base as materialized (
  select t.*, e.slug as event_slug from public.tour_departures t
  left join public.events e on e.id=t.event_id
  where t.published and (t.event_id is null or (e.id is not null and e.duplicate_of_id is null
    and e.is_public and e.review_status in ('approved','auto') and coalesce(e.status,'active') <> 'cancelled'))
), filtered as materialized (
  select b.* from base b where
    case when p_filters->>'when' = 'past' then coalesce(b.ends_on,b.starts_on) < p_today
    else coalesce(b.ends_on,b.starts_on,(b.announced_month || '-01')::date + interval '1 month' - interval '1 day',p_today::timestamp) >= p_today end
    and (coalesce(p_filters->>'q','') = '' or concat_ws(' ',b.title,b.title_i18n::text,b.source_name,b.summary,array_to_string(b.destinations,' ')) ilike '%' || left(p_filters->>'q',160) || '%')
    and (coalesce(p_filters->>'month','') = '' or coalesce(to_char(b.starts_on,'YYYY-MM'),b.announced_month) = p_filters->>'month')
    and (coalesce(p_filters->>'operator','') = '' or b.source_name = p_filters->>'operator')
    and (coalesce(p_filters->>'destination','') = '' or p_filters->>'destination' = any(b.destinations))
    and (coalesce(p_filters->>'type','') = '' or b.tour_type = p_filters->>'type')
    and (coalesce(p_filters->>'audience','') = '' or b.audience = p_filters->>'audience')
    and (coalesce(p_filters->>'length','') = ''
      or (p_filters->>'length' = 'short' and b.duration_days between 1 and 7)
      or (p_filters->>'length' = 'week' and b.duration_days between 8 and 14)
      or (p_filters->>'length' = 'long' and b.duration_days >= 15))
    and (coalesce(p_filters->>'available','false') <> 'true' or p_filters->>'when' = 'past' or b.booking_status = 'on_sale')
), page as (
  select * from filtered order by
    case when p_filters->>'when' = 'past' then starts_on end desc nulls last,
    case when coalesce(p_filters->>'when','') <> 'past' then coalesce(starts_on,(announced_month || '-01')::date) end asc nulls last,
    title,id
  limit least(greatest(coalesce(p_limit,12),1),50) offset greatest(coalesce(p_offset,0),0)
)
select jsonb_build_object(
  'total',(select count(*) from filtered),
  'items',coalesce((select jsonb_agg(to_jsonb(p)) from page p),'[]'::jsonb),
  'destination_risks',public.tour_destination_risks(array(select distinct unnest(country_codes) from page)),
  'operators',(select coalesce(jsonb_agg(x.source_name order by x.source_name),'[]'::jsonb) from (select distinct source_name from base) x),
  'destinations',(select coalesce(jsonb_agg(x.name order by x.name),'[]'::jsonb) from (select distinct unnest(destinations) as name from base) x)
);
$function$;

commit;
