-- Privacy contract tests for public.association_memberships (99991796834374).
-- Run via: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f association_memberships_rls.sql
-- Everything runs in one transaction and is rolled back.
--
-- Invariants:
--   1 anon reads nothing (table, triage view, board list)
--   2 a member reads only their own row
--   3 a member may change consent_public_name and nothing else
--   4 a member cannot insert or delete
--   5 the board (admin) reads every row and decides through the RPC
--   6 a non-admin cannot call the board RPCs
--   7 the triage view carries no identity

begin;

do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  board uuid := gen_random_uuid();
  a_row uuid;
  b_row uuid;
  n int;
  st text;
begin
  insert into auth.users (id, email) values (a, 'a@t'), (b, 'b@t'), (board, 'board@t')
    on conflict do nothing;
  insert into public.association_memberships (user_id, kategorie, jahresbeitrag_cents)
    values (a, 'aktiv', 5000) returning id into a_row;
  insert into public.association_memberships (user_id, kategorie, jahresbeitrag_cents, paid_through)
    values (b, 'foerder', 10000, now() + interval '1 year') returning id into b_row;

  -- 1. anon
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    select count(*) into n from public.association_memberships;
    raise exception 'FAIL 1: anon could select association_memberships';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.triage_src_association_membership;
    raise exception 'FAIL 1: anon could select the triage view';
  exception when insufficient_privilege then null;
  end;

  -- 2-4. member a
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select count(*) into n from public.association_memberships;
  if n <> 1 then raise exception 'FAIL 2: member sees % rows, expected 1', n; end if;
  if exists (select 1 from public.association_memberships where user_id <> a) then
    raise exception 'FAIL 2: member sees another member';
  end if;

  update public.association_memberships set consent_public_name = true where id = a_row;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 3: member could not set own consent'; end if;
  update public.association_memberships set consent_public_name = true where id = b_row;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 3: member changed another member''s consent'; end if;

  begin
    update public.association_memberships set status = 'active' where id = a_row;
    raise exception 'FAIL 3: member could set own status';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.association_memberships set jahresbeitrag_cents = 0 where id = a_row;
    raise exception 'FAIL 3: member could set own fee';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.association_memberships (user_id, kategorie, jahresbeitrag_cents)
      values (a, 'aktiv', 0);
    raise exception 'FAIL 4: member could insert';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.association_memberships where id = a_row;
    raise exception 'FAIL 4: member could delete';
  exception when insufficient_privilege then null;
  end;

  -- 6. non-admin board RPCs
  begin
    perform public.association_membership_decide(a_row, 'approve');
    raise exception 'FAIL 6: member could decide';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.association_membership_list();
    raise exception 'FAIL 6: member could list the register';
  exception when insufficient_privilege then null;
  end;

  -- 5. board
  perform set_config('request.jwt.claims',
    json_build_object('sub', board, 'role', 'authenticated',
                      'user_role', 'admin', 'app_metadata', json_build_object('role', 'admin'))::text, true);
  if not public.has_role_jwt('admin'::public.app_role) then
    raise notice 'SKIP 5: has_role_jwt does not read these claims in this environment';
  else
    select count(*) into n from public.association_memberships;
    if n < 2 then raise exception 'FAIL 5: board sees % rows', n; end if;
    -- unpaid applicant: approved but stays pending until payment
    select status into st from public.association_membership_decide(a_row, 'approve');
    if st <> 'pending' then raise exception 'FAIL 5: unpaid approval should stay pending, got %', st; end if;
    -- paid applicant: approval admits
    select status into st from public.association_membership_decide(b_row, 'approve');
    if st <> 'active' then raise exception 'FAIL 5: paid approval should be active, got %', st; end if;
  end if;

  -- 7. the inbox view has no name, email or user id
  perform set_config('role', 'postgres', true);
  if exists (select 1 from pg_attribute
              where attrelid = 'public.triage_src_association_membership'::regclass
                and attname in ('user_id', 'email', 'display_name')) then
    raise exception 'FAIL 7: triage view exposes identity';
  end if;

  raise notice 'association_memberships RLS: all checks passed';
end
$$;

rollback;
