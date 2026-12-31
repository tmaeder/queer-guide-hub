-- Contact email for events, kept for the backend only.
--
-- events grants SELECT on the whole table to anon, so an events.email column
-- would be public the moment it exists. The email lives in its own table that
-- only admins and service_role can read.
--
-- Sources, best first: an email the event itself names (organizer_contact),
-- the organizer organization, the venue. A row with source 'manual' is never
-- replaced by the refresh. 'website' rows (found on the event's own site by a
-- crawl) are replaced only by an email the event itself names.

create table if not exists public.event_emails (
  event_id uuid primary key references public.events(id) on delete cascade,
  email text not null,
  source text not null check (source in ('manual', 'event', 'website', 'organizer', 'venue')),
  updated_at timestamptz not null default now()
);

alter table public.event_emails enable row level security;
revoke all on public.event_emails from anon, authenticated;
grant select, insert, update, delete on public.event_emails to authenticated;
grant all on public.event_emails to service_role;

drop policy if exists event_emails_admin on public.event_emails;
create policy event_emails_admin on public.event_emails
  for all to authenticated
  using (public.has_role_jwt('admin'))
  with check (public.has_role_jwt('admin'));

create or replace function public.refresh_event_emails()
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
     where e.duplicate_of_id is null and x.email is not null
  ),
  best as (
    select distinct on (event_id) event_id, email, source, rank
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

revoke all on function public.refresh_event_emails() from public, anon, authenticated;
grant execute on function public.refresh_event_emails() to service_role;

select public.refresh_event_emails();

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Event contact emails', 'event_emails_refresh',
  jsonb_build_object('type', 'rpc', 'jobname', 'event_emails_refresh'),
  true, '{"type":"schedule"}'::jsonb, '37 6 * * *', '[]'::jsonb, 'system',
  'Daily: copies a contact email onto each event from its own organizer contact, organizer organization or venue. Stored in event_emails, never public.',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'event_emails_refresh') then
    perform cron.schedule('event_emails_refresh', '37 6 * * *',
      $cmd$select public.refresh_event_emails()$cmd$);
  end if;
end
$cron$;

do $verify$
begin
  if has_table_privilege('anon', 'public.event_emails', 'select') then
    raise exception 'event_emails is readable by anon';
  end if;
  if not exists (select 1 from cron.job where jobname = 'event_emails_refresh' and active) then
    raise exception 'event_emails_refresh: no active cron';
  end if;
  if (select count(*) from public.event_emails) = 0 then
    raise warning 'event_emails is empty after backfill';
  end if;
end
$verify$;
