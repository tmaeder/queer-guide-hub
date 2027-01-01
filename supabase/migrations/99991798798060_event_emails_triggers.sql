-- Keep event_emails current without a schedule.
--
-- The release guard refuses a migration that schedules a cron, so instead of a
-- daily refresh the rows are recomputed when their inputs change: an event is
-- created or its venue/organizer/organizer_contact changes, or a venue's or
-- organization's email changes. Same rules as refresh_event_emails():
-- 'manual' rows are never replaced, 'website' rows only by the event's own
-- organizer_contact email.

create or replace function public.refresh_event_emails_for(p_ids uuid[])
returns integer
language sql
security definer
set search_path = public
as $$
  with cand as (
    select e.id event_id, x.email, x.source, x.rank
      from public.events e
      left join public.organizations o on o.id = e.organizer_id and o.duplicate_of_id is null
      left join public.venues v on v.id = e.venue_id and v.duplicate_of_id is null
      cross join lateral (values
        (public.canonicalize_contact_email(substring(e.organizer_contact from '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')), 'event', 1),
        (public.canonicalize_contact_email(o.email), 'organizer', 2),
        (public.canonicalize_contact_email(v.email), 'venue', 3)
      ) x(email, source, rank)
     where e.id = any(p_ids) and e.duplicate_of_id is null and x.email is not null
  ),
  best as (
    select distinct on (event_id) event_id, email, source
      from cand order by event_id, rank
  ),
  up as (
    insert into public.event_emails (event_id, email, source)
    select event_id, email, source from best
    on conflict (event_id) do update
       set email = excluded.email, source = excluded.source, updated_at = now()
     where event_emails.source <> 'manual'
       and (event_emails.source <> 'website' or excluded.source = 'event')
       and (event_emails.email, event_emails.source) is distinct from (excluded.email, excluded.source)
    returning 1
  )
  select count(*)::int from up;
$$;

revoke all on function public.refresh_event_emails_for(uuid[]) from public, anon, authenticated;
grant execute on function public.refresh_event_emails_for(uuid[]) to service_role;

create or replace function public.tg_event_emails_from_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_event_emails_for(array[new.id]);
  return null;
end;
$$;

create or replace function public.tg_event_emails_from_venue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_event_emails_for(array(select id from public.events where venue_id = new.id));
  return null;
end;
$$;

create or replace function public.tg_event_emails_from_organization()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_event_emails_for(array(select id from public.events where organizer_id = new.id));
  return null;
end;
$$;

revoke all on function public.tg_event_emails_from_event() from public, anon, authenticated;
revoke all on function public.tg_event_emails_from_venue() from public, anon, authenticated;
revoke all on function public.tg_event_emails_from_organization() from public, anon, authenticated;

drop trigger if exists event_emails_from_event on public.events;
create trigger event_emails_from_event
  after insert or update of venue_id, organizer_id, organizer_contact on public.events
  for each row execute function public.tg_event_emails_from_event();

drop trigger if exists event_emails_from_venue on public.venues;
create trigger event_emails_from_venue
  after update of email on public.venues
  for each row when (old.email is distinct from new.email)
  execute function public.tg_event_emails_from_venue();

drop trigger if exists event_emails_from_organization on public.organizations;
create trigger event_emails_from_organization
  after update of email on public.organizations
  for each row when (old.email is distinct from new.email)
  execute function public.tg_event_emails_from_organization();

-- Catch up on events created between the backfill and this migration.
select public.refresh_event_emails();

do $verify$
begin
  if has_table_privilege('anon', 'public.event_emails', 'select') then
    raise exception 'event_emails is readable by anon';
  end if;
  if (select count(*) from pg_trigger where tgname in
      ('event_emails_from_event', 'event_emails_from_venue', 'event_emails_from_organization')
      and not tgisinternal) <> 3 then
    raise exception 'event_emails triggers missing';
  end if;
end
$verify$;
