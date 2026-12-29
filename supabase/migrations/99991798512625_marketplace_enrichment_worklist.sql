-- marketplace_enrich_weekly auto-paused on three HTTP 500 load/statement-timeout
-- failures. The existing ordered index walks complete and duplicate rows before
-- filtering them out; pg_stat_statements observed 67 completed selector calls
-- averaging 5.0s (7.7s max), approximately 32.7k shared buffers per call.
-- Keep the original exact gap predicate and null-first / oldest-first order,
-- but make the eligible index small and both timestamp ranges index conditions.
-- This migration deliberately does not change the timeout, scheduler or pause.
do $idx$
begin
  set local lock_timeout = '2s';
  create index if not exists marketplace_listings_enrich_due_idx
    on public.marketplace_listings (link_checked_at nulls first, id)
    where status = 'active' and duplicate_of_id is null and external_url is not null
      and (description is null or description = '' or images is null or images = '{}'::text[]);
end
$idx$;

create or replace function public.marketplace_due_for_enrichment(
  p_stale_before timestamptz, p_limit integer default 10
)
returns table(id uuid, external_url text, affiliate_url text, description text, images text[])
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_left integer := case when p_limit >= 1 then least(p_limit, 60) else 10 end;
  v_got integer;
begin
  if p_stale_before is null then
    raise exception 'p_stale_before is required' using errcode = '22004';
  end if;

  -- Do not combine the two ranges with OR: once no work is due, the
  -- original ordered scan could walk the entire index.
  return query
    select l.id, l.external_url, l.affiliate_url, l.description, l.images
      from public.marketplace_listings l
      where l.status = 'active' and l.duplicate_of_id is null and l.external_url is not null
        and (l.description is null or l.description = '' or l.images is null or l.images = '{}'::text[])
        and l.link_checked_at is null
      order by l.link_checked_at asc nulls first, l.id
      limit v_left;
  get diagnostics v_got = row_count;
  v_left := v_left - v_got;
  if v_left <= 0 then return; end if;

  return query
    select l.id, l.external_url, l.affiliate_url, l.description, l.images
      from public.marketplace_listings l
      where l.status = 'active' and l.duplicate_of_id is null and l.external_url is not null
        and (l.description is null or l.description = '' or l.images is null or l.images = '{}'::text[])
        and l.link_checked_at < p_stale_before
      order by l.link_checked_at asc nulls first, l.id
      limit v_left;
end;
$function$;

revoke all on function public.marketplace_due_for_enrichment(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.marketplace_due_for_enrichment(timestamptz, integer) to service_role;
