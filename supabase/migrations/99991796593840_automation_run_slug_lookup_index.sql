-- Single-statement migration: build without blocking automation run writes.
-- Snapshot totals and last productive-run lookups filter by slug, not ID.
create index concurrently if not exists admin_automation_runs_slug_started_idx
  on public.admin_automation_runs(automation_slug,started_at desc);
