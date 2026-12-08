-- Two-factor recovery codes.
--
-- Until now a member who lost their authenticator app could not get back in on
-- their own: 99991796690125 refuses every AAL1 request of an enrolled member,
-- and its header says "there are no backup codes ... support removes the
-- factor". On a platform whose members may not want to explain who they are to
-- a support inbox, that is a lock-out, and it is one more reason not to turn
-- two-factor on at all.
--
-- Design:
--   * 10 one-time codes per member, 10 characters from a 32-symbol alphabet
--     (50 bits each), shown once. Only a salted SHA-256 is stored.
--   * mfa_recovery_codes_generate(): needs an AAL2 session (the member just
--     passed the second factor), replaces any unused codes, returns the new
--     ones once.
--   * mfa_recovery_codes_remaining(): count of unused codes, for Settings.
--   * mfa_recovery_code_consume(user, code): service_role ONLY, called by the
--     mfa-recover edge function, which then removes the member's TOTP factors
--     through the Auth admin API (the supported path; this file never writes
--     auth.mfa_factors). 5 wrong codes per hour per member, then refused.
--     The consume is a plain UPDATE ... RETURNING, so two concurrent requests
--     cannot both use one code.
--
-- No table grants to anon/authenticated: everything goes through the
-- functions. RLS is on with no policies, so a direct read returns nothing.

create table if not exists public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists mfa_recovery_codes_user_unused_idx
  on public.mfa_recovery_codes (user_id) where used_at is null;
alter table public.mfa_recovery_codes enable row level security;
revoke all on public.mfa_recovery_codes from public, anon, authenticated;

create table if not exists public.mfa_recovery_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now(),
  ok boolean not null
);
create index if not exists mfa_recovery_attempts_user_time_idx
  on public.mfa_recovery_attempts (user_id, attempted_at desc);
alter table public.mfa_recovery_attempts enable row level security;
revoke all on public.mfa_recovery_attempts from public, anon, authenticated;

-- Normalised code -> salted hash. Salting with the user id means one stored
-- hash cannot be matched against another member's codes.
create or replace function api_private.mfa_recovery_hash(p_user uuid, p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(
    extensions.digest(
      p_user::text || ':' || upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')),
      'sha256'),
    'hex');
$$;
revoke all on function api_private.mfa_recovery_hash(uuid, text) from public;

create or replace function public.mfa_recovery_codes_generate()
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  -- 24 letters (no I, O) + 8 digits (no 0, 1) = 32: no modulo bias.
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  out text[] := '{}';
  b bytea;
  code text;
  i int;
  j int;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' then
    raise exception 'Two-factor verification required' using errcode = '42501', hint = 'mfa_required';
  end if;

  delete from public.mfa_recovery_codes where user_id = v_user and used_at is null;

  for i in 1..10 loop
    b := extensions.gen_random_bytes(10);
    code := '';
    for j in 0..9 loop
      code := code || substr(alphabet, (get_byte(b, j) % 32) + 1, 1);
    end loop;
    insert into public.mfa_recovery_codes (user_id, code_hash)
    values (v_user, api_private.mfa_recovery_hash(v_user, code));
    out := out || (substr(code, 1, 5) || '-' || substr(code, 6, 5));
  end loop;
  return out;
end;
$$;
revoke all on function public.mfa_recovery_codes_generate() from public, anon;
grant execute on function public.mfa_recovery_codes_generate() to authenticated;

create or replace function public.mfa_recovery_codes_remaining()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.mfa_recovery_codes
   where user_id = auth.uid() and used_at is null;
$$;
revoke all on function public.mfa_recovery_codes_remaining() from public, anon;
grant execute on function public.mfa_recovery_codes_remaining() to authenticated;

-- Returns 'ok', 'wrong' or 'rate_limited'. service_role only.
create or replace function public.mfa_recovery_code_consume(p_user uuid, p_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fails int;
  v_id uuid;
begin
  if p_user is null then
    return 'wrong';
  end if;

  select count(*) into v_fails
    from public.mfa_recovery_attempts
   where user_id = p_user and not ok and attempted_at > now() - interval '1 hour';
  if v_fails >= 5 then
    return 'rate_limited';
  end if;

  update public.mfa_recovery_codes
     set used_at = now()
   where id = (select id from public.mfa_recovery_codes
                where user_id = p_user and used_at is null
                  and code_hash = api_private.mfa_recovery_hash(p_user, p_code)
                limit 1
                for update skip locked)
     and used_at is null
  returning id into v_id;

  insert into public.mfa_recovery_attempts (user_id, ok) values (p_user, v_id is not null);
  delete from public.mfa_recovery_attempts
   where user_id = p_user and attempted_at < now() - interval '1 day';

  return case when v_id is null then 'wrong' else 'ok' end;
end;
$$;
revoke all on function public.mfa_recovery_code_consume(uuid, text) from public, anon, authenticated;
grant execute on function public.mfa_recovery_code_consume(uuid, text) to service_role;

-- Postconditions.
do $verify$
declare
  v_user uuid := gen_random_uuid();
begin
  if api_private.mfa_recovery_hash(v_user, 'abcde-fghjk') <> api_private.mfa_recovery_hash(v_user, ' ABCDEFGHJK ') then
    raise exception 'P1 failed: recovery-code normalisation is not stable';
  end if;
  if api_private.mfa_recovery_hash(v_user, 'ABCDEFGHJK') = api_private.mfa_recovery_hash(gen_random_uuid(), 'ABCDEFGHJK') then
    raise exception 'P2 failed: recovery-code hash is not salted per member';
  end if;
  if has_function_privilege('authenticated', 'public.mfa_recovery_code_consume(uuid, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mfa_recovery_code_consume(uuid, text)', 'EXECUTE') then
    raise exception 'P3 failed: consume is callable by a client role';
  end if;
  if has_table_privilege('authenticated', 'public.mfa_recovery_codes', 'SELECT')
     or has_table_privilege('anon', 'public.mfa_recovery_codes', 'SELECT') then
    raise exception 'P4 failed: recovery code hashes are readable by a client role';
  end if;
end
$verify$;
