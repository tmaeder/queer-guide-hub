-- Reviews are only as visible as the thing they review; share preferences are private.
--
-- venue_reviews and marketplace_reviews had SELECT policies of `true`, so a review
-- (and its author's user_id) stayed readable to anonymous visitors even when the
-- venue itself is hidden from them: cruising venues and venues in criminalizing
-- countries are signed-in only (venues RLS), but a review of one was not. Reading
-- such a review links a member's id to a cruising spot or a high-risk location.
-- Both tables held 0 rows when this shipped, so nothing was exposed yet; the first
-- review would have been.
--
-- The new policies delegate to the reviewed row: `exists (select 1 from venues ...)`
-- runs under the caller's own RLS, so whatever rule hides a venue (safety gating,
-- cruising, future rules) hides its reviews too, without restating it here. The
-- author always sees their own review.
--
-- user_footprint_share_prefs (which footprint categories a member shares) was also
-- readable by everyone. The app reads only the caller's own row; the public footprint
-- goes through footprint_public_stats(), a definer function that is unaffected.

drop policy if exists "Venue reviews are publicly readable" on public.venue_reviews;
create policy "Venue reviews follow venue visibility" on public.venue_reviews
  for select to anon, authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.venues v where v.id = venue_reviews.venue_id)
  );

drop policy if exists "Marketplace reviews public read access" on public.marketplace_reviews;
create policy "Marketplace reviews follow listing visibility" on public.marketplace_reviews
  for select to anon, authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.marketplace_listings l where l.id = marketplace_reviews.listing_id)
  );

drop policy if exists share_prefs_select_any on public.user_footprint_share_prefs;
create policy share_prefs_select_own on public.user_footprint_share_prefs
  for select to authenticated
  using (user_id = (select auth.uid()));

do $verify$
declare
  v_bad text;
  -- Restore the caller's role, not RESET ROLE: under `db push` that drops back to
  -- the CLI login role (see 99991796686541).
  v_role text := current_user;
begin
  select string_agg(tablename || '.' || policyname, ', ') into v_bad
    from pg_policies
   where schemaname = 'public'
     and tablename in ('venue_reviews','marketplace_reviews','user_footprint_share_prefs')
     and cmd in ('SELECT','ALL')
     and btrim(qual) = 'true';
  if v_bad is not null then
    raise exception 'P1 failed: open read policy remains: %', v_bad;
  end if;

  if (select count(*) from pg_policies
       where schemaname = 'public'
         and tablename in ('venue_reviews','marketplace_reviews','user_footprint_share_prefs')
         and cmd = 'SELECT') <> 3 then
    raise exception 'P2 failed: expected exactly one SELECT policy per table';
  end if;

  -- The queries the app issues must still run for anon.
  set local role anon;
  perform r.rating from public.venue_reviews r limit 1;
  perform r.rating from public.marketplace_reviews r limit 1;
  if exists (select 1 from public.user_footprint_share_prefs) then
    raise exception 'P3 failed: anon can read share preferences';
  end if;
  execute format('set local role %I', v_role);
end
$verify$;
