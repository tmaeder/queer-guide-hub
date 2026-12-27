-- Let the tag engine raise a product's content rating without rewriting its label.
--
-- content_rating was GENERATED from (subcategory, title, description), so the only
-- way to raise it was to overwrite the merchant's subcategory label. That label is
-- evidence for the v4 taxonomy trigger: in the 2026-12-26 10:20 run, 8 of 9 rating
-- raises erased the product's fine category.
--
-- Now:
--   content_rating_floor  a minimum rating a writer (the tag engine) can set.
--   content_rating        a plain column kept by a BEFORE trigger that runs LAST:
--                         the stricter of marketplace_content_rating(...) and the floor.
--
-- DROP EXPRESSION keeps the stored values and does not rewrite the table (353 MB,
-- 10 indexes on content_rating), unlike ALTER COLUMN ... SET EXPRESSION.
--
-- Search: trg_search_documents_marketplace_upd already compares content_rating in
-- its WHEN clause, but UPDATE OF fires on the columns named in the statement, and a
-- floor-only update never names content_rating. content_rating_floor is added to the
-- UPDATE OF list so the search document (which gates on the rating) is rebuilt.

-- Brief ACCESS EXCLUSIVE locks below; retry instead of queueing every reader behind us.
do $lock$
declare v_try int := 0;
begin
  loop
    begin
      set local lock_timeout = '2s';
      alter table public.marketplace_listings
        add column if not exists content_rating_floor text
        check (content_rating_floor in ('sfw','suggestive','adult','explicit'));
      if exists (select 1 from pg_attribute
                  where attrelid = 'public.marketplace_listings'::regclass
                    and attname = 'content_rating' and attgenerated = 's') then
        alter table public.marketplace_listings alter column content_rating drop expression;
      end if;
      exit;
    exception when lock_not_available then
      v_try := v_try + 1;
      if v_try >= 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$lock$;

comment on column public.marketplace_listings.content_rating_floor is
  'Minimum content rating set by a writer (tag engine) without changing subcategory. content_rating = stricter of marketplace_content_rating(subcategory, title, description) and this.';

create or replace function public.marketplace_listings_content_rating()
returns trigger
language plpgsql
set search_path = ''
as $fn$
declare
  v_ranks constant text[] := array['sfw','suggestive','adult','explicit'];
  v_base text := public.marketplace_content_rating(new.subcategory, new.title, new.description);
begin
  new.content_rating := case
    when new.content_rating_floor is not null
     and array_position(v_ranks, new.content_rating_floor) > array_position(v_ranks, v_base)
    then new.content_rating_floor else v_base end;
  return new;
end
$fn$;

-- zzzz_ sorts after every other BEFORE trigger (last today: zzzy_human_field_edit),
-- so it sees the final subcategory/title/description of the row.
drop trigger if exists zzzz_marketplace_content_rating on public.marketplace_listings;
create trigger zzzz_marketplace_content_rating
  before insert or update on public.marketplace_listings
  for each row execute function public.marketplace_listings_content_rating();

-- Add content_rating_floor to the search trigger's UPDATE OF list (string patch of
-- the live definition, so its other columns and WHEN clause are kept as they are).
do $search$
declare
  v_def text;
  v_try int := 0;
begin
  select pg_get_triggerdef(oid) into v_def from pg_trigger
   where tgrelid = 'public.marketplace_listings'::regclass
     and tgname = 'trg_search_documents_marketplace_upd';
  if v_def is null then
    raise notice 'trg_search_documents_marketplace_upd not present; skipping';
    return;
  end if;
  if position('content_rating_floor' in v_def) > 0 then return; end if;
  if position('AFTER UPDATE OF ' in v_def) = 0 then
    raise exception 'unexpected trigger shape: %', left(v_def, 200);
  end if;
  v_def := replace(v_def, 'AFTER UPDATE OF ', 'AFTER UPDATE OF content_rating_floor, ');
  loop
    begin
      set local lock_timeout = '2s';
      drop trigger trg_search_documents_marketplace_upd on public.marketplace_listings;
      execute v_def;
      exit;
    exception when lock_not_available then
      v_try := v_try + 1;
      if v_try >= 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$search$;

do $verify$
declare v_def text;
begin
  if exists (select 1 from pg_attribute where attrelid = 'public.marketplace_listings'::regclass
              and attname = 'content_rating' and attgenerated <> '') then
    raise exception 'content_rating is still generated';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.marketplace_listings'::regclass
                  and tgname = 'zzzz_marketplace_content_rating' and tgenabled = 'O') then
    raise exception 'rating trigger missing';
  end if;
  select pg_get_triggerdef(oid) into v_def from pg_trigger
   where tgrelid = 'public.marketplace_listings'::regclass and tgname = 'trg_search_documents_marketplace_upd';
  if v_def is not null and position('content_rating_floor' in v_def) = 0 then
    raise exception 'search trigger does not fire on content_rating_floor';
  end if;
  -- DROP EXPRESSION keeps stored values (documented). Spot-check 500 rows only: a full
  -- scan with the rating function took 77 s on prod, and this transaction still holds
  -- the ACCESS EXCLUSIVE lock from DROP EXPRESSION, blocking every marketplace read.
  if exists (select 1 from (select subcategory, title, description, content_rating
                              from public.marketplace_listings
                             where content_rating_floor is null limit 500) s
              where s.content_rating is distinct from
                    public.marketplace_content_rating(s.subcategory, s.title, s.description)) then
    raise exception 'a stored content_rating disagrees with its function';
  end if;
end
$verify$;
