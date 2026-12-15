begin;
set local lock_timeout = '30s';
insert into public.event_types (slug,name,description,icon,is_active)
values ('tour','Trip / Tour','Dated LGBTQ+ group trips and guided tours','Compass',true)
on conflict (slug) do nothing;

create table public.tour_departures (
  id uuid primary key default gen_random_uuid(),
  event_id uuid unique references public.events(id) on delete cascade,
  organization_id uuid references public.organizations(id),
  source_key text not null unique,
  source_url text not null check (source_url ~ '^https://[^[:space:]]+$'),
  alternate_urls text[] not null default '{}',
  source_name text not null check (length(btrim(source_name)) > 0),
  title text not null check (length(btrim(title)) > 0),
  summary text not null default '',
  destinations text[] not null default '{}',
  country_codes text[] not null default '{}',
  tour_type text not null check (tour_type in ('group_trip','cruise','day_tour','private_trip','travel_guide')),
  audience text not null check (audience in ('mixed','gay_men','women','women_trans_nonbinary','trans_nonbinary')),
  starts_on date,
  ends_on date,
  announced_month text check (announced_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  duration_days smallint check (duration_days between 1 and 365),
  price_from numeric check (price_from >= 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  booking_status text not null default 'on_request' check (booking_status in ('on_sale','on_request','waitlist','sold_out','announced')),
  checked_at timestamptz not null,
  schedule_note text not null default '',
  published boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint tour_dates_ordered check (ends_on is null or (starts_on is not null and ends_on >= starts_on)),
  constraint tour_date_precision check (starts_on is null or announced_month is null),
  constraint tour_price_currency check (price_from is null or currency is not null),
  constraint tour_dated_event check (starts_on is null or event_id is not null)
);
comment on table public.tour_departures is 'Tour package facts alongside events, following cruise_sailings. Dated departures reuse an event. Month-only announcements and reference guides have no event until exact dates exist. Cruise package dates do not overwrite sailing dates.';
create index tour_departures_starts_on on public.tour_departures(starts_on);
alter table public.tour_departures enable row level security;
revoke all on public.tour_departures from anon, authenticated;
grant select on public.tour_departures to anon, authenticated;
grant insert, update, delete on public.tour_departures to authenticated;
grant all on public.tour_departures to service_role;
create policy tour_departures_read on public.tour_departures for select to anon, authenticated
using (published and (event_id is null or exists (
  select 1 from public.events e where e.id = event_id and e.duplicate_of_id is null
  and e.is_public and e.review_status in ('approved','auto')
)));
create policy tour_departures_admin on public.tour_departures for all to authenticated
using (public.has_role_jwt('admin')) with check (public.has_role_jwt('admin'));

-- Public country-level law facts only, like cruise_country_risk. No entity or
-- traveller data is exposed. A multi-country tour checks every stated country.
create or replace function public.tour_destination_risks(p_codes text[])
returns jsonb language sql stable security definer set search_path = '' as $fn$
 select coalesce(jsonb_agg(jsonb_build_object('country',jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'code',c.code),'risk',public.cruise_country_risk(c.id)) order by c.name),'[]'::jsonb)
 from public.countries c where c.code=any(p_codes) and c.duplicate_of_id is null;
$fn$;
revoke all on function public.tour_destination_risks(text[]) from public;
grant execute on function public.tour_destination_risks(text[]) to anon,authenticated,service_role;

create or replace function public.list_tours(p_filters jsonb default '{}'::jsonb, p_today date default current_date, p_limit int default 12, p_offset int default 0)
returns jsonb language sql stable security invoker set search_path = public as $fn$
with base as materialized (
  select t.*, e.slug as event_slug from public.tour_departures t
  left join public.events e on e.id=t.event_id
  where t.published and (t.event_id is null or (e.id is not null and e.duplicate_of_id is null
    and e.is_public and e.review_status in ('approved','auto') and coalesce(e.status,'active') <> 'cancelled'))
), filtered as materialized (
  select b.* from base b where
    case when p_filters->>'when' = 'past' then coalesce(b.ends_on,b.starts_on) < p_today
    else coalesce(b.ends_on,b.starts_on,(b.announced_month || '-01')::date + interval '1 month' - interval '1 day',p_today::timestamp) >= p_today end
    and (coalesce(p_filters->>'q','') = '' or concat_ws(' ',b.title,b.source_name,b.summary,array_to_string(b.destinations,' ')) ilike '%' || left(p_filters->>'q',160) || '%')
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
$fn$;
revoke all on function public.list_tours(jsonb,date,int,int) from public;
grant execute on function public.list_tours(jsonb,date,int,int) to anon,authenticated,service_role;
commit;
