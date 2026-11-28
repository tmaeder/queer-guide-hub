-- Fill the drug interaction chart for individual benzodiazepines and opioids
-- from TripSit's class ratings.
--
-- The gap: Alprazolam, Diazepam, Lorazepam, Midazolam, Heroin, Morphine,
-- Oxycodone and Fentanyl sat on the chart's axis with 2-4 cells each (all
-- eve&rave), while Benzodiazepines and Opioids carried ~33 TripSit ratings.
--
-- The evidence: TripSit's drugs.json files each of these eight under the
-- category `benzodiazepine` or `opioid`, and its combos.json publishes ratings
-- for the CLASS only (`benzodiazepines`, `opioids`) — no per-drug entry exists
-- for any of them. So the class rating is TripSit's own answer for the member.
--
-- Deliberately NOT inherited:
--   * Methamphetamine. TripSit's `amphetamines` key is an alias of
--     amphetamine, not a class that contains methamphetamine.
--   * Tramadol, Kratom. Tramadol has its own TripSit ratings; Kratom is filed
--     as both opioid and stimulant, so neither class answers for it.
--   * Two members of the same class (Alprazolam + Diazepam). TripSit rates no
--     class against itself.
--
-- Attribution: derived rows carry their own source name, "TripSit (class
-- rating)", so the credit line never presents a derived value as a direct
-- TripSit cell, and the note says which class the rating is for. A pair any
-- other source already holds is left alone. The TripSit sync only touches
-- source = 'tripsit', so it never sees these rows.
--
-- Freshness: the rows are rebuilt from the class rows by
-- refresh_substance_class_interactions(), run here and by a statement trigger
-- whenever a TripSit row changes, and they inherit the class row's fetched_at.

create table if not exists public.substance_interaction_class_members (
  member_tag_id uuid primary key references public.unified_tags(id) on delete cascade,
  class_tag_id  uuid not null references public.unified_tags(id) on delete cascade,
  constraint substance_interaction_class_members_distinct check (member_tag_id <> class_tag_id)
);

comment on table public.substance_interaction_class_members is
  'Drugs that TripSit rates only through their class (drugs.json category). refresh_substance_class_interactions() copies the class ratings to each member.';

alter table public.substance_interaction_class_members enable row level security;
revoke all on public.substance_interaction_class_members from anon, authenticated;

insert into public.substance_interaction_class_members (member_tag_id, class_tag_id)
select m.id, c.id
  from (values
    ('alprazolam', 'benzodiazepines'),
    ('diazepam',   'benzodiazepines'),
    ('lorazepam',  'benzodiazepines'),
    ('midazolam',  'benzodiazepines'),
    ('heroin',     'opioids'),
    ('morphine',   'opioids'),
    ('oxycodone',  'opioids'),
    ('fentanyl',   'opioids')
  ) v(member, klass)
  join public.unified_tags m on m.slug = v.member
  join public.unified_tags c on c.slug = v.klass
on conflict (member_tag_id) do update set class_tag_id = excluded.class_tag_id;

create or replace function public.refresh_substance_class_interactions()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  c_source constant text := 'TripSit (class rating)';
  v_deleted  int;
  v_inserted int;
begin
  -- Our own writes below fire the statement trigger; this tells it to stand down.
  perform set_config('app.substance_class_refresh', 'on', true);
  delete from public.substance_interactions where source = c_source;
  get diagnostics v_deleted = row_count;

  -- Each side of a pair resolves to the tag TripSit actually rated: a member
  -- maps to its class, anything else to itself. A pair qualifies when at least
  -- one side is a member, the two resolved tags differ, and TripSit rated them.
  with ends as (
    select t.id, coalesce(cm.class_tag_id, t.id) as rated_as, cm.class_tag_id is not null as is_member
      from public.unified_tags t
      left join public.substance_interaction_class_members cm on cm.member_tag_id = t.id
     where t.id in (select member_tag_id from public.substance_interaction_class_members)
        or t.id in (select tag_a_id from public.substance_interactions where source = 'tripsit')
        or t.id in (select tag_b_id from public.substance_interactions where source = 'tripsit')
  ),
  pairs as (
    select least(x.id, y.id) a, greatest(x.id, y.id) b,
           least(x.rated_as, y.rated_as) ra, greatest(x.rated_as, y.rated_as) rb
      from ends x join ends y on x.id < y.id
     where (x.is_member or y.is_member) and x.rated_as <> y.rated_as
  ),
  ins as (
    insert into public.substance_interactions
      (tag_a_id, tag_b_id, status, note, source, source_url, source_pair, fetched_at, updated_at)
    select p.a, p.b, si.status,
           concat_ws(' ', si.note,
             'TripSit rates this for ' || string_agg(distinct cls.name, ' and ') || ' as a class.'),
           c_source, si.source_url, si.source_pair, si.fetched_at, si.updated_at
      from pairs p
      join public.substance_interactions si
        on si.source = 'tripsit' and si.tag_a_id = p.ra and si.tag_b_id = p.rb
      join public.substance_interaction_class_members cm on cm.member_tag_id in (p.a, p.b)
      join public.unified_tags cls on cls.id = cm.class_tag_id
     where not exists (select 1 from public.substance_interactions o
                        where o.tag_a_id = p.a and o.tag_b_id = p.b)
     group by p.a, p.b, si.status, si.note, si.source_url, si.source_pair, si.fetched_at, si.updated_at
    returning 1
  )
  select count(*) into v_inserted from ins;

  perform set_config('app.substance_class_refresh', 'off', true);

  return jsonb_build_object('deleted', v_deleted, 'inserted', v_inserted);
end
$fn$;

revoke all on function public.refresh_substance_class_interactions() from public, anon, authenticated;

create or replace function public.tg_refresh_substance_class_interactions()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
begin
  if current_setting('app.substance_class_refresh', true) is distinct from 'on' then
    perform public.refresh_substance_class_interactions();
  end if;
  return null;
end
$fn$;

revoke all on function public.tg_refresh_substance_class_interactions() from public, anon, authenticated;

drop trigger if exists trg_substance_class_interactions on public.substance_interactions;
create trigger trg_substance_class_interactions
  after insert or update or delete on public.substance_interactions
  for each statement execute function public.tg_refresh_substance_class_interactions();

select public.refresh_substance_class_interactions();

do $verify$
declare
  v_members int;
  v_rows    int;
  v_thin    int;
begin
  select count(*) into v_members from public.substance_interaction_class_members;
  if v_members <> 8 then
    raise exception 'class members: expected 8, found %', v_members;
  end if;

  select count(*) into v_rows from public.substance_interactions where source = 'TripSit (class rating)';
  if v_rows < 100 then
    raise exception 'class ratings: only % rows derived', v_rows;
  end if;

  -- Every member now carries at least 20 ratings on the chart.
  select count(*) into v_thin
    from public.substance_interaction_class_members cm
   where (select count(*) from public.substance_interactions si
           where cm.member_tag_id in (si.tag_a_id, si.tag_b_id)) < 20;
  if v_thin > 0 then
    raise exception 'class ratings: % members still have under 20 ratings', v_thin;
  end if;

  -- A derived row never claims to be a direct TripSit cell.
  if exists (select 1 from public.substance_interactions si
              join public.substance_interaction_class_members cm
                on cm.member_tag_id in (si.tag_a_id, si.tag_b_id)
             where si.source = 'tripsit') then
    raise exception 'a class member carries a row attributed directly to tripsit';
  end if;
end
$verify$;
