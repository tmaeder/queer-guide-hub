-- Member-facing authenticity status ("phase 2" of 99991796677616).
--
-- A member could not see their own authenticity level anywhere: the only
-- readers of public.user_authenticity were the admin RPCs. This adds
-- my_authenticity(), which /settings/verification calls.
--
-- What it returns, and what it deliberately leaves out:
--   * level, level_since, computed_at          -- the stored level, which is
--     what the platform acts on (manual and freeze precedence already applied)
--   * checks                                   -- the SEVEN ladder inputs,
--     computed live by trust_compute_authenticity so a member who just
--     confirmed their email sees it now, not after the next recompute
--   * thresholds                               -- read from trust_config, so
--     the client never carries a copy of the numbers
--   NOT manual_level / manual_note / manual_set_by: a moderator's note is not
--     written for the member, and revealing it can tip off a bad actor.
--   NOT frozen / flag_freeze / would_freeze: these disclose an open risk flag.
--
-- The owner-read SELECT grant from 99991796677616 is withdrawn for the same
-- reason: through it a member could read manual_note and the risk-flag keys in
-- components directly over PostgREST. No client or edge function reads the
-- table as `authenticated` (admin reads go through SECURITY DEFINER RPCs), so
-- this RPC becomes the only member path.

create or replace function public.my_authenticity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_live jsonb;
  v_row  public.user_authenticity;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;

  v_live := public.trust_compute_authenticity(v_uid);
  if v_live is null then
    return null;
  end if;

  select * into v_row from public.user_authenticity where user_id = v_uid;

  return jsonb_build_object(
    'level',       coalesce(v_row.level, 0),
    'level_since', v_row.level_since,
    'computed_at', v_row.computed_at,
    'checks', jsonb_build_object(
      'email_confirmed',     (v_live->'components'->>'email_confirmed')::boolean,
      'account_days',        (v_live->'components'->>'account_days')::int,
      'active_days_180d',    (v_live->'components'->>'active_days_180d')::int,
      'activity_points',     (v_live->'components'->>'activity_points')::int,
      'qualifying_vouches',  (v_live->'components'->>'qualifying_vouches')::int,
      'independent_circles', (v_live->'components'->>'independent_circles')::int,
      'verified_actions',    (v_live->'components'->>'verified_actions')::int
    ),
    'thresholds', jsonb_build_object(
      'l1', jsonb_build_object(
        'min_account_days', public.trust_cfg_num('ladder.l1.min_account_days'),
        'min_active_days',  public.trust_cfg_num('ladder.l1.min_active_days')),
      'l2', jsonb_build_object(
        'min_account_days',   public.trust_cfg_num('ladder.l2.min_account_days'),
        'min_vouches',        public.trust_cfg_num('ladder.l2.min_vouches'),
        'min_activity_score', public.trust_cfg_num('ladder.l2.min_activity_score')),
      'l3', jsonb_build_object(
        'min_account_days',        public.trust_cfg_num('ladder.l3.min_account_days'),
        'min_vouches',             public.trust_cfg_num('ladder.l3.min_vouches'),
        'min_independent_circles', public.trust_cfg_num('ladder.l3.min_independent_circles'),
        'min_verified_actions',    public.trust_cfg_num('ladder.l3.min_verified_actions'))
    )
  );
end;
$$;

revoke all on function public.my_authenticity() from public, anon;
grant execute on function public.my_authenticity() to authenticated;

comment on function public.my_authenticity() is
  'The caller''s own authenticity level, live ladder checks and thresholds. No moderator notes, no risk-flag state.';

-- Withdraw direct owner reads (see header).
drop policy if exists user_authenticity_owner_read on public.user_authenticity;
revoke select on public.user_authenticity from authenticated;

-- Postconditions.
do $verify$
begin
  if not has_function_privilege('authenticated', 'public.my_authenticity()', 'EXECUTE') then
    raise exception 'my_authenticity: authenticated cannot execute';
  end if;
  if has_function_privilege('anon', 'public.my_authenticity()', 'EXECUTE') then
    raise exception 'my_authenticity: anon can execute';
  end if;
  if has_table_privilege('authenticated', 'public.user_authenticity', 'SELECT') then
    raise exception 'user_authenticity: authenticated still has SELECT';
  end if;
  -- Called with no JWT (as db push runs), the function must refuse rather
  -- than return someone's row.
  begin
    perform public.my_authenticity();
    raise exception 'my_authenticity: returned without auth.uid()';
  exception when insufficient_privilege then
    null;
  end;
end
$verify$;
