-- Alias registrations must reflect the canonical scraper's existing disable decision.
update public.ingestion_sources i set is_enabled=false,updated_at=now()
from public.scrape_sources s where i.slug=s.slug and i.edge_function='scrape-web-sources'
 and i.slug in('equaldex-api','equaldex-timeline') and not s.is_enabled and i.is_enabled;

-- Recover Foursquare's registry outcome from actual completed, nonempty source nodes.
with observed as (
 select max((state->>'completed_at')::timestamptz) at
 from public.pipeline_runs p
 cross join lateral jsonb_array_elements(p.pipeline_snapshot->'nodes') n
 cross join lateral (select p.node_states->(n->>'id') state) x
 where n->>'type'='source-foursquare' and state->>'status'='completed'
  and coalesce((state->>'items_out')::integer,0)>0
  and not coalesce((p.context->>'dry_run')::boolean,false)
)
update public.ingestion_sources s set last_run_at=o.at,last_success_at=o.at,last_error=null,updated_at=now()
from observed o where s.slug='foursquare-os' and o.at is not null
 and (s.last_run_at is null or s.last_run_at<o.at);

-- Budget exhaustion is resumable deferred work, not an unknown HTTP adapter failure.
update public.ingestion_sources set
 last_error='Festival text extraction deferred: daily LLM budget exhausted (100/100); resumes after UTC daily reset',
 updated_at=now()
where slug='festival-programme' and last_error='Adapter failed (HTTP 200)'
 and exists(select 1 from public.llm_budget where caller_key='festival-programme' and spent_today>=daily_cap);
