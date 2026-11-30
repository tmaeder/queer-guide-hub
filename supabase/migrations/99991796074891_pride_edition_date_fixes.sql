-- Four Pride/festival records corrected from their organisers' own pages (2026-11-30).
--
-- Each was raised by event-description-source-review (issue edition_calendar_source_check)
-- with the organiser page as evidence; the remaining nine of that cohort need 2027 dates
-- the organisers have not published yet and stay open.
--   Dublin Pride 2027   organiser lists 23–27 June; stored start was 24 June
--   Helsinki Pride 2027 pride.fi (fi + en) lists Pride Week 28 June–4 July; stored 21–27 June
--   Delhi Queer Pride 2026  collective announced postponement on 18 Nov 2026 -> postponed
--   National Queer Arts Festival 2027  organiser pauses the festival until 2028 -> cancelled
-- Every write is guarded on the stored value it replaces, so a later correction wins.
set local lock_timeout='5s';

update public.events set start_date = '2027-06-23T00:00:00+00', updated_at = now()
 where id = 'ecb6ae13-5ac3-4445-94a9-ff9d118b07d3' and start_date = '2027-06-24T00:00:00+00';

update public.events set start_date = '2027-06-28T00:00:00+00', end_date = '2027-07-04T00:00:00+00', updated_at = now()
 where id = '8a7c78f5-9e37-4d82-bccb-8a8d797da63e'
   and start_date = '2027-06-21T00:00:00+00' and end_date = '2027-06-27T00:00:00+00';

update public.events set liveness_status = 'postponed', updated_at = now()
 where id = '5aba797c-e65f-4432-84e2-70db1393fac3' and liveness_status is distinct from 'postponed';

update public.events set liveness_status = 'cancelled', updated_at = now()
 where id = '38440e9c-7e4d-4b1b-9fbb-8941d33a3185' and liveness_status is distinct from 'cancelled';

update public.event_quality_issues
 set status = 'resolved', resolution = 'organiser_source_applied', resolved_at = now()
 where status = 'open' and issue_code = 'edition_calendar_source_check'
   and id in ('b0f3ebe3-051e-48b4-af16-43eea5f72498','3d780cda-6d02-4f36-949d-eb0ccb4caa86',
              '7ae18247-ac0c-46cc-a858-025c689933ab','82fe69fa-3023-4229-baf4-2a387d030096');

do $verify$ begin
 if exists(select 1 from public.events where id='ecb6ae13-5ac3-4445-94a9-ff9d118b07d3' and start_date='2027-06-24T00:00:00+00')
  or exists(select 1 from public.events where id='8a7c78f5-9e37-4d82-bccb-8a8d797da63e' and start_date='2027-06-21T00:00:00+00')
  or exists(select 1 from public.events where id='5aba797c-e65f-4432-84e2-70db1393fac3' and liveness_status is distinct from 'postponed')
  or exists(select 1 from public.events where id='38440e9c-7e4d-4b1b-9fbb-8941d33a3185' and liveness_status is distinct from 'cancelled') then
  raise exception 'pride date fixes did not land';
 end if;
end $verify$;
