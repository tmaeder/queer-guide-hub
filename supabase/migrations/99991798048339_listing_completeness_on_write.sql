-- marketplace_listings.completeness_score: computed on write; the full recompute runs daily.
--
-- content_completeness_recompute ran hourly and read every listing (75k rows, trimming
-- every description) twice, to update ~5-10 rows a run. Measured on prod: one of the two
-- scans takes 56 s. The score is a pure function of the row, so a BEFORE trigger keeps it
-- current on every insert and update, and the recompute becomes a once-a-day safety net
-- (it also still covers hotels, 325 rows, < 1 s).
--
-- The trigger is named zzz_* so it runs after the other BEFORE triggers (price_usd,
-- website sanitizing, derive), and is unscoped because those triggers change columns the
-- UPDATE statement never names. The expression is the recompute's own.

create or replace function public.marketplace_listing_completeness_trg()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  new.completeness_score :=
    ( (nullif(trim(new.title), '') is not null)::int * 20
    + (nullif(trim(new.description), '') is not null)::int * 20
    + (coalesce(nullif(trim(new.external_url), ''), nullif(trim(new.website), '')) is not null)::int * 15
    + (coalesce(cardinality(new.images), 0) > 0)::int * 15
    + (nullif(trim(new.brand), '') is not null)::int * 10
    + (nullif(trim(new.category), '') is not null)::int * 10
    + (new.price_usd is not null)::int * 10 )::smallint;
  return new;
end
$function$;

revoke all on function public.marketplace_listing_completeness_trg() from public, anon, authenticated;

-- marketplace_listings is written constantly; CREATE TRIGGER needs a SHARE ROW EXCLUSIVE
-- lock, and a long wait for it would queue every reader behind it. Retry short waits.
do $attach$
declare
  i int;
begin
  for i in 1..60 loop
    begin
      set local lock_timeout = '5s';
      -- No DROP TRIGGER: it needs ACCESS EXCLUSIVE, which every long reader blocks.
      if exists (select 1 from pg_trigger where tgrelid = 'public.marketplace_listings'::regclass
                 and tgname = 'zzz_marketplace_listings_completeness') then
        return;
      end if;
      create trigger zzz_marketplace_listings_completeness
        before insert or update on public.marketplace_listings
        for each row execute function public.marketplace_listing_completeness_trg();
      return;
    exception when lock_not_available then
      perform pg_sleep(2);
    end;
  end loop;
  raise exception 'could not lock marketplace_listings to attach the completeness trigger';
end
$attach$;

select public.cron_reschedule_logged(
  'content_completeness_recompute', '50 4 * * *',
  'listing completeness is computed on write (zzz_marketplace_listings_completeness); the recompute is a daily safety net');

do $verify$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.marketplace_listings'::regclass
                 and tgname = 'zzz_marketplace_listings_completeness' and tgenabled <> 'D') then
    raise exception 'zzz_marketplace_listings_completeness is not attached';
  end if;
  if exists (select 1 from cron.job where jobname = 'content_completeness_recompute' and schedule <> '50 4 * * *') then
    raise exception 'content_completeness_recompute was not rescheduled';
  end if;
end
$verify$;
