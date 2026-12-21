# Content link checker

Cloudflare dispatches bounded batches throughout the week. Each current link is
due after seven days. Queue delivery is serial with one-second pacing between
requests. A blocked URL stays parked until edited, and HTTP 403 or 429 puts the
whole host on a seven-day cooldown. Gated content is excluded from the queue.

Publish with `LINK_CHECKS_ENABLED=false` until the migration is live. Enable
`LINK_CHECKS_ENABLED=true` to collect results. Review them in Engine diagnostics
under **Content links**. Short links get one redirect and are recorded before
changing live event display fields.

```sh
supabase db query --linked --agent=no --output csv "
select entity_id,field,last_checked_at
from public.content_link_checks where entity_type='event' and link_status='redirected'
and final_url is not null and not suspicious
and public.url_host(input_url) in ('bit.ly','tinyurl.com','t.co')
order by last_checked_at,entity_id" > event-short-links-dry-run.csv
```

For reviewed report entries, call
`public.apply_short_event_link(event_id,field,true)` as service role.
`LINK_SHORT_REDIRECT_APPLY=true` applies new verified short links automatically
after the Worker records the check. Source records retain their provenance.
