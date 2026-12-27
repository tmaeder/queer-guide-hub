-- A product's category and its protection level (content_rating) can each be corrected
-- without moving the other.
--
-- content_rating = stricter of marketplace_content_rating(subcategory, title, description)
-- and content_rating_floor. So any subcategory change could lower it: on 2026-12-27 the
-- tag engine proposed "Apparel and Accessories" for 29 latex garments of one fetish shop
-- because their titles say "dress" or "leggings", and approving one would have made it
-- safe-for-work. run_marketplace_review_autotriage approves such rows on its own when the
-- text names no fetish word. 9 active listings were lowered to sfw that way.
--
-- Now, in the BEFORE trigger that computes the rating:
--   1. A changed subcategory alone (same title and text) never lowers the rating: the
--      previous rating becomes the floor.
--   2. content_rating_override is the level staff set by hand; it wins in both directions.
--      It is dropped when title or text later changes to something stricter.
--   3. A signed-in user who is not staff can change neither floor nor override.

do $lock$
declare
  v_try int := 0;
  v_def text;
begin
  loop
    begin
      set local lock_timeout = '2s';
      alter table public.marketplace_listings
        add column if not exists content_rating_override text
        check (content_rating_override in ('sfw','suggestive','adult','explicit'));
      -- UPDATE OF fires on the columns a statement names; an override-only update names
      -- none of the others, and the search document carries the rating.
      select pg_get_triggerdef(oid) into v_def from pg_trigger
       where tgrelid = 'public.marketplace_listings'::regclass
         and tgname = 'trg_search_documents_marketplace_upd';
      if v_def is not null and position('content_rating_override' in v_def) = 0 then
        if position('AFTER UPDATE OF ' in v_def) = 0 then
          raise exception 'unexpected trigger shape: %', left(v_def, 200);
        end if;
        drop trigger trg_search_documents_marketplace_upd on public.marketplace_listings;
        execute replace(v_def, 'AFTER UPDATE OF ', 'AFTER UPDATE OF content_rating_override, ');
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

comment on column public.marketplace_listings.content_rating_override is
  'Protection level set by staff. Wins over the computed content_rating and its floor, up or down. Automation must not write it.';

create or replace function public.marketplace_listings_content_rating()
returns trigger
language plpgsql
set search_path = ''
as $fn$
declare
  v_ranks constant text[] := array['sfw','suggestive','adult','explicit'];
  v_base text := public.marketplace_content_rating(new.subcategory, new.title, new.description);
  v_same_text boolean;
begin
  if auth.uid() is not null
    and not coalesce(public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]), false) then
    if tg_op = 'UPDATE' then
      new.content_rating_floor := old.content_rating_floor;
      new.content_rating_override := old.content_rating_override;
    else
      new.content_rating_floor := null;
      new.content_rating_override := null;
    end if;
  end if;

  if tg_op = 'UPDATE' then
    v_same_text := new.title is not distinct from old.title
      and new.description is not distinct from old.description;

    if not v_same_text and new.content_rating_override is not null
      and new.content_rating_override is not distinct from old.content_rating_override
      and array_position(v_ranks, v_base) > array_position(v_ranks,
            public.marketplace_content_rating(old.subcategory, old.title, old.description)) then
      new.content_rating_override := null;
    end if;

    if v_same_text and new.subcategory is distinct from old.subcategory
      and new.content_rating_floor is not distinct from old.content_rating_floor
      and new.content_rating_override is null and old.content_rating_override is null
      and array_position(v_ranks, old.content_rating)
          > greatest(array_position(v_ranks, v_base), coalesce(array_position(v_ranks, new.content_rating_floor), 1)) then
      new.content_rating_floor := old.content_rating;
    end if;
  end if;

  new.content_rating := case
    when new.content_rating_override is not null then new.content_rating_override
    when new.content_rating_floor is not null
     and array_position(v_ranks, new.content_rating_floor) > array_position(v_ranks, v_base)
    then new.content_rating_floor else v_base end;
  return new;
end
$fn$;

select set_config('app.actor', 'migration:marketplace_rating_independent_of_category', true);

-- Close the open proposals that rest on text alone.
update public.entity_review_queue
   set status = 'rejected', reviewed_at = now(),
       reviewer_note = 'auto-triage: a text classification alone may not lower the protection level'
 where entity_type = 'marketplace' and field = 'subcategory' and status = 'open'
   and model in ('extract', 'llm')
   and proposed_value ? 'from_rating';

-- Give back the level a machine approval of a text-only proposal took away.
update public.marketplace_listings l
   set content_rating_floor = q.from_rating
  from (select distinct on (entity_id) entity_id, proposed_value->>'from_rating' as from_rating
          from public.entity_review_queue
         where entity_type = 'marketplace' and field = 'subcategory' and status = 'approved'
           and model in ('extract', 'llm') and reviewer_id is null
           and reviewed_at >= '2026-10-01'
           and proposed_value->>'from_rating' in ('adult', 'explicit')
         order by entity_id, reviewed_at desc) q
 where l.id = q.entity_id
   and l.content_rating = 'sfw'
   and l.content_rating_override is null;

do $verify$
begin
  if exists (select 1 from public.entity_review_queue
              where entity_type = 'marketplace' and field = 'subcategory' and status = 'open'
                and model in ('extract', 'llm') and proposed_value ? 'from_rating') then
    raise exception 'a text-only lowering proposal is still open';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.marketplace_listings'::regclass
                  and tgname = 'zzzz_marketplace_content_rating' and tgenabled = 'O') then
    raise exception 'rating trigger missing';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
