# Event lifecycle

Cloudflare runs this Worker every 15 minutes. Each run stores a report in
`event_lifecycle_reports` for up to 100 events. A known end time takes precedence
over a one-day fallback in the event's local timezone. The existing database
cron still deindexes long-past events.

Deploy with `EVENT_LIFECYCLE_APPLY=false` to preview. Review the saved report as
an operator before setting the repository variable `EVENT_LIFECYCLE_APPLY=true`
and dispatching the deploy workflow. Each apply rechecks the reported expiry,
skips rescheduled events, and marks eligible rows `completed`.

Export the preview from a linked Supabase CLI session. The command writes a CSV
of IDs and timestamps.

```sh
supabase db query --linked --agent=no --output csv "
select r.id as report_id, r.cutoff, candidate.id as event_id, candidate.expires_at
from public.event_lifecycle_reports r
cross join lateral jsonb_to_recordset(r.candidates) as candidate(id uuid,expires_at timestamptz)
where r.id=(select id from public.event_lifecycle_reports order by cutoff desc limit 1)
order by candidate.expires_at,candidate.id" > event-lifecycle-dry-run.csv
```

Counting reports and applied rows requires service-role access.

```sql
select cutoff, jsonb_array_length(candidates) as candidates, archived_count, applied_at
from public.event_lifecycle_reports order by cutoff desc limit 5;
```
