-- Trip expense splitting (Spliit-style) on trip_budget_items.
--
-- The trip Budget tab already recorded who paid and who shared a cost, but
-- every cost was split EVENLY, a repayment could not be recorded, and an
-- expense could not be edited from the UI. This adds what a group needs to
-- actually settle a trip:
--
--   split_mode       evenly | shares | percentage | amount
--   split_shares     {user_id: number} for the three non-even modes
--                      shares      -> relative weights (2 = twice a 1)
--                      percentage  -> must sum to 100
--                      amount      -> must sum to the expense amount
--   is_reimbursement a repayment from paid_by to the single person in
--                    split_among. It moves balances exactly like an expense
--                    paid for that person, and is excluded from spending
--                    totals (it is a transfer, not spending).
--   notes, updated_at
--
-- Consistency is enforced in a BEFORE trigger rather than trusted to the
-- client, because the balance math on every member's screen reads these
-- columns: a percentage split summing to 90 would silently leave 10% of a
-- cost owed by nobody.
--
-- The trigger also requires the payer and every participant to be members
-- of the trip. Before this, paid_by / split_among were free uuids that RLS
-- (which checks only the WRITER) never looked at.
--
-- The table held 0 rows when this was written, so no backfill is needed;
-- the defaults describe every pre-existing row correctly anyway (evenly,
-- not a reimbursement).

alter table public.trip_budget_items
  add column if not exists split_mode text not null default 'evenly',
  add column if not exists split_shares jsonb,
  add column if not exists is_reimbursement boolean not null default false,
  add column if not exists notes text,
  add column if not exists updated_at timestamptz;

alter table public.trip_budget_items
  drop constraint if exists trip_budget_items_split_mode_check;
alter table public.trip_budget_items
  add constraint trip_budget_items_split_mode_check
  check (split_mode in ('evenly', 'shares', 'percentage', 'amount'));

alter table public.trip_budget_items
  drop constraint if exists trip_budget_items_amount_positive;
alter table public.trip_budget_items
  add constraint trip_budget_items_amount_positive check (amount > 0);

alter table public.trip_budget_items
  drop constraint if exists trip_budget_items_notes_length;
alter table public.trip_budget_items
  add constraint trip_budget_items_notes_length check (notes is null or char_length(notes) <= 2000);

create or replace function public.trip_budget_items_validate()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_member uuid;
  v_key text;
  v_val numeric;
  v_sum numeric := 0;
  v_keys int := 0;
begin
  new.updated_at := case when tg_op = 'UPDATE' then now() else new.updated_at end;

  if new.split_among is null or cardinality(new.split_among) = 0 then
    raise exception 'an expense must be split among at least one person'
      using errcode = '23514';
  end if;

  if (select count(distinct x) from unnest(new.split_among) x) <> cardinality(new.split_among) then
    raise exception 'split_among contains duplicates' using errcode = '23514';
  end if;

  -- Payer and participants must belong to the trip.
  if not api_private.is_trip_member(new.trip_id, new.paid_by) then
    raise exception 'paid_by is not a member of this trip' using errcode = '23514';
  end if;
  foreach v_member in array new.split_among loop
    if not api_private.is_trip_member(new.trip_id, v_member) then
      raise exception 'split_among contains someone who is not a member of this trip'
        using errcode = '23514';
    end if;
  end loop;

  if new.is_reimbursement then
    if cardinality(new.split_among) <> 1 or new.split_among[1] = new.paid_by then
      raise exception 'a reimbursement goes from paid_by to exactly one other member'
        using errcode = '23514';
    end if;
    new.split_mode := 'evenly';
    new.split_shares := null;
    return new;
  end if;

  if new.split_mode = 'evenly' then
    new.split_shares := null;
    return new;
  end if;

  if new.split_shares is null or jsonb_typeof(new.split_shares) <> 'object' then
    raise exception 'split_shares is required for split_mode %', new.split_mode
      using errcode = '23514';
  end if;

  for v_key in select jsonb_object_keys(new.split_shares) loop
    if not (v_key = any (array(select x::text from unnest(new.split_among) x))) then
      raise exception 'split_shares has a key that is not in split_among: %', v_key
        using errcode = '23514';
    end if;
    if jsonb_typeof(new.split_shares -> v_key) <> 'number' then
      raise exception 'split_shares values must be numbers' using errcode = '23514';
    end if;
    v_val := (new.split_shares ->> v_key)::numeric;
    if v_val < 0 then
      raise exception 'split_shares values must not be negative' using errcode = '23514';
    end if;
    v_sum := v_sum + v_val;
    v_keys := v_keys + 1;
  end loop;

  if v_keys <> cardinality(new.split_among) then
    raise exception 'split_shares must have one entry per person in split_among'
      using errcode = '23514';
  end if;

  if new.split_mode = 'shares' and v_sum <= 0 then
    raise exception 'shares must add up to more than zero' using errcode = '23514';
  elsif new.split_mode = 'percentage' and abs(v_sum - 100) > 0.01 then
    raise exception 'percentages must add up to 100 (got %)', v_sum using errcode = '23514';
  elsif new.split_mode = 'amount' and abs(v_sum - new.amount) > 0.01 then
    raise exception 'amounts must add up to the expense amount (got % of %)', v_sum, new.amount
      using errcode = '23514';
  end if;

  return new;
end;
$fn$;

revoke all on function public.trip_budget_items_validate() from public, anon, authenticated;

drop trigger if exists trg_trip_budget_items_validate on public.trip_budget_items;
create trigger trg_trip_budget_items_validate
  before insert or update on public.trip_budget_items
  for each row execute function public.trip_budget_items_validate();

comment on column public.trip_budget_items.split_mode is
  'How amount is divided among split_among: evenly, shares (weights), percentage (sums to 100) or amount (sums to amount). Validated by trg_trip_budget_items_validate.';
comment on column public.trip_budget_items.split_shares is
  '{user_id: number} for split_mode shares/percentage/amount; NULL for evenly.';
comment on column public.trip_budget_items.is_reimbursement is
  'A repayment from paid_by to split_among[1]. Moves balances; excluded from spending totals.';

-- The shared-trip page lists budget items as spending. A repayment between
-- two members is not spending, and naming who paid whom back is not
-- something a public share link should carry. Patched in place (exactly-once
-- anchor) rather than restated, so the rest of that function is untouched.
do $patch$
declare
  v_src text := pg_get_functiondef('api_private.get_shared_trip_view(text)'::regprocedure);
  v_from text := 'where b.trip_id = v_trip.id';
  v_to text := 'where b.trip_id = v_trip.id and not b.is_reimbursement';
begin
  if position('b.is_reimbursement' in v_src) > 0 then
    raise notice 'get_shared_trip_view already excludes reimbursements';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'get_shared_trip_view: anchor "%" not found exactly once', v_from;
  end if;
  execute replace(v_src, v_from, v_to);
end;
$patch$;

-- Postconditions, against a throwaway trip in a subtransaction that is
-- always rolled back. Skipped on a database with no auth user or city
-- (a rebuild from zero).
do $verify$
declare
  v_user uuid;
  v_city uuid;
  v_trip uuid;
  v_ok boolean;
begin
  if position('b.is_reimbursement' in
      pg_get_functiondef('api_private.get_shared_trip_view(text)'::regprocedure)) = 0 then
    raise exception 'P0 failed: shared trip view does not exclude reimbursements';
  end if;

  select id into v_user from auth.users limit 1;
  select id into v_city from public.cities where duplicate_of_id is null limit 1;
  if v_user is null or v_city is null then
    raise notice 'trip expense postconditions skipped: no user/city';
    return;
  end if;

  begin
    insert into public.trips (owner_id, title, primary_city_id, currency)
    values (v_user, 'probe', v_city, 'EUR') returning id into v_trip;
    if not exists (select 1 from public.trip_members where trip_id = v_trip and user_id = v_user) then
      insert into public.trip_members (trip_id, user_id, role, accepted_at)
      values (v_trip, v_user, 'owner', now());
    end if;

    -- P1: a valid amount split is accepted.
    insert into public.trip_budget_items
      (trip_id, title, amount, currency, paid_by, split_among, split_mode, split_shares)
    values (v_trip, 'probe', 10, 'EUR', v_user, array[v_user], 'amount',
      jsonb_build_object(v_user::text, 10));

    -- P2: percentages that do not add up to 100 are refused.
    v_ok := false;
    begin
      insert into public.trip_budget_items
        (trip_id, title, amount, currency, paid_by, split_among, split_mode, split_shares)
      values (v_trip, 'probe', 10, 'EUR', v_user, array[v_user], 'percentage',
        jsonb_build_object(v_user::text, 90));
    exception when check_violation then v_ok := true;
    end;
    if not v_ok then raise exception 'P2 failed: a 90%% split was accepted'; end if;

    -- P3: a participant who is not a trip member is refused.
    v_ok := false;
    begin
      insert into public.trip_budget_items
        (trip_id, title, amount, currency, paid_by, split_among)
      values (v_trip, 'probe', 10, 'EUR', v_user, array[gen_random_uuid()]);
    exception when check_violation then v_ok := true;
    end;
    if not v_ok then raise exception 'P3 failed: a non-member participant was accepted'; end if;

    -- P4: a reimbursement to oneself is refused.
    v_ok := false;
    begin
      insert into public.trip_budget_items
        (trip_id, title, amount, currency, paid_by, split_among, is_reimbursement)
      values (v_trip, 'probe', 10, 'EUR', v_user, array[v_user], true);
    exception when check_violation then v_ok := true;
    end;
    if not v_ok then raise exception 'P4 failed: a self-reimbursement was accepted'; end if;

    raise exception using errcode = 'P0001', message = 'rollback-probe';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'rollback-probe' then raise; end if;
  end;
end;
$verify$;
