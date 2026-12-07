-- Message signatures: each device gets an ECDSA P-256 signing key next to its
-- ECDH key. Every encrypted message carries a signature from the sender's
-- device inside the ciphertext, so a group member who holds the shared epoch
-- key can no longer forge a message as another member.
--
-- The public signing key lives on the device row. It can be set once, by the
-- device's owner, and never changed: clients pin it per device on first use, so
-- a swapped key reads as a changed security code.

alter table public.e2ee_devices
  add column if not exists signing_key text
    check (signing_key is null or signing_key ~ '^[A-Za-z0-9+/]{87}=$');

create or replace function public.e2ee_set_signing_key(p_device uuid, p_signing_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_signing_key !~ '^[A-Za-z0-9+/]{87}=$' then
    raise exception 'e2ee_bad_signing_key' using errcode = '22023';
  end if;
  update public.e2ee_devices set signing_key = p_signing_key
   where id = p_device and user_id = auth.uid() and revoked_at is null and signing_key is null;
  if not found and not exists (
    select 1 from public.e2ee_devices
     where id = p_device and user_id = auth.uid() and signing_key = p_signing_key) then
    raise exception 'e2ee_signing_key_not_set' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.e2ee_set_signing_key(uuid, text) from public, anon;
grant execute on function public.e2ee_set_signing_key(uuid, text) to authenticated;

do $verify$
declare
  v_dev uuid;
  v_owner uuid;
  v_other uuid;
  k1 text := repeat('A', 87) || '=';
  k2 text := repeat('B', 87) || '=';
begin
  if has_function_privilege('anon', 'public.e2ee_set_signing_key(uuid,text)', 'EXECUTE')
     or has_table_privilege('authenticated', 'public.e2ee_devices', 'UPDATE') then
    raise exception 'P1 failed: signing key writable outside the RPC';
  end if;

  select id, user_id into v_dev, v_owner from public.e2ee_devices
   where revoked_at is null and signing_key is null limit 1;
  if v_dev is null then return; end if;
  select u.id into v_other from auth.users u where u.id <> v_owner limit 1;

  -- Probe inside a subtransaction so nothing is written.
  begin
    if v_other is not null then
      perform set_config('request.jwt.claims', json_build_object('sub', v_other)::text, true);
      begin
        perform public.e2ee_set_signing_key(v_dev, k1);
        raise exception 'P2 failed: another user set a signing key';
      exception when insufficient_privilege then null;
      end;
    end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner)::text, true);
    perform public.e2ee_set_signing_key(v_dev, k1);
    perform public.e2ee_set_signing_key(v_dev, k1); -- same key again: fine
    begin
      perform public.e2ee_set_signing_key(v_dev, k2);
      raise exception 'P3 failed: signing key replaced';
    exception when insufficient_privilege then null;
    end;
    raise exception using errcode = 'QGOK0', message = 'probe done';
  exception when sqlstate 'QGOK0' then null;
  end;
  perform set_config('request.jwt.claims', '{}', true);
end
$verify$;
