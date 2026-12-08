-- Passkeys enrolled before server-side WebAuthn verification stored no public
-- key, so verify-authentication can never accept them (409 "Passkey not
-- verifiable"). Their owners were still flagged is_enrolled, which hides
-- "Set up a passkey" in Settings, so they had no way to replace the dead one.
-- Measured 2026-12-08: 1 such row (enrolled 2026-02-17).

update public.user_passkeys
   set is_revoked = true
 where public_key_b64 is null
   and is_revoked = false;

update public.user_passkey_enrollment e
   set is_enrolled = false,
       updated_at = now()
 where e.is_enrolled
   and not exists (
     select 1 from public.user_passkeys p
      where p.user_id = e.user_id
        and not p.is_revoked
        and p.public_key_b64 is not null
   );

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad
    from public.user_passkey_enrollment e
   where e.is_enrolled
     and not exists (
       select 1 from public.user_passkeys p
        where p.user_id = e.user_id and not p.is_revoked and p.public_key_b64 is not null
     );
  if v_bad <> 0 then
    raise exception 'revoke_unverifiable_passkeys: % users still enrolled with no usable passkey', v_bad;
  end if;
end
$verify$;
