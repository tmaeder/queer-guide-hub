-- Gamification rows are the member's own; a score is visible only where the
-- member's profile is.
--
-- user_gamification, user_achievements and user_community_score each had a SELECT
-- policy of `true` for anon and authenticated. anon held no table SELECT, so the
-- exposure was to signed-in members, who could read every member's row:
--   * user_gamification: last_checkin_date, total_checkins, total_venues, streaks;
--   * user_achievements: what each member earned and when;
--   * user_community_score: points, per-domain breakdown and last_event_at.
-- Measured before this change: user_community_score held 2 rows, one belonging to a
-- member whose profile is private, both with last_event_at set.
--
-- After:
--   * user_gamification, user_achievements: owner only. The app reads them only for
--     the signed-in user (useGamification, AchievementToast).
--   * user_community_score: owner, or a member whose profile row the caller can see.
--     The subquery runs under the caller's own profiles RLS, so private profiles stay
--     hidden without restating the rule here.
--   * last_event_at: no longer readable by members at all (same reasoning as
--     profiles.last_seen_at in 99991796686541). The owner's hooks select explicit
--     columns. Realtime drops columns the subscriber cannot select.
-- anon's INSERT/UPDATE/DELETE grants on all three are revoked. No policy allowed
-- those writes, but one wrong policy would have.

revoke insert, update, delete on public.user_gamification, public.user_achievements,
  public.user_community_score from anon;

drop policy if exists gamification_public_select on public.user_gamification;
create policy gamification_select_own on public.user_gamification
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_achievements_public_select on public.user_achievements;
create policy user_achievements_select_own on public.user_achievements
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_community_score_public_select on public.user_community_score;
create policy user_community_score_select_visible on public.user_community_score
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.profiles p where p.user_id = user_community_score.user_id)
  );

revoke select on public.user_community_score from authenticated;
grant select (user_id, total_points, weekly_delta, monthly_delta, level,
              domain_breakdown, updated_at)
  on public.user_community_score to authenticated;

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
     and tablename in ('user_gamification','user_achievements','user_community_score')
     and cmd in ('SELECT','ALL')
     and btrim(qual) = 'true';
  if v_bad is not null then
    raise exception 'P1 failed: open read policy remains: %', v_bad;
  end if;

  if has_column_privilege('authenticated', 'public.user_community_score'::regclass, 'last_event_at', 'SELECT')
     or has_table_privilege('anon', 'public.user_community_score', 'SELECT') then
    raise exception 'P2 failed: last_event_at still readable';
  end if;

  if has_table_privilege('anon', 'public.user_gamification', 'INSERT')
     or has_table_privilege('anon', 'public.user_achievements', 'UPDATE')
     or has_table_privilege('anon', 'public.user_community_score', 'DELETE') then
    raise exception 'P3 failed: anon write grants remain';
  end if;

  -- The owner and public-score queries the app issues must still compile.
  set local role authenticated;
  perform user_id, total_points, weekly_delta, monthly_delta, level, domain_breakdown, updated_at
     from public.user_community_score limit 1;
  perform achievement_slug, earned_at from public.user_achievements limit 1;
  perform * from public.user_gamification limit 1;
  execute format('set local role %I', v_role);
end
$verify$;
