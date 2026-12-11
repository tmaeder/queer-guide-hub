-- Show a member's AGE on their profile, only when they opt in.
--
-- profiles.date_of_birth is never-public PII (friends_birthdays,
-- 20260711121100). This adds a derived `age` integer to
-- get_public_profile_safe when the member set
-- privacy_settings.age_visibility = 'public' (a checkbox under the date of
-- birth in Settings -> Profile). Absent or any other value = hidden; the
-- default is off. The date itself is never returned.
--
-- The opt-in key is deliberately NOT part of the Privacy tab's grouped levels,
-- so "set everything to public" cannot publish the age by accident.
--
-- The owner always gets their own age back (they can see their own DOB
-- anyway). Profile-level visibility (private / community / friends) is checked
-- earlier in the function and still applies: an opted-in age only reaches
-- viewers who may see the full profile.
--
-- Patched from the live definition with an exactly-once anchor, not restated
-- (the function lives in api_private since 20261021174528 and has been patched
-- by later migrations).

do $patch$
declare
  v_src  text := pg_get_functiondef('api_private.get_public_profile_safe(uuid)'::regprocedure);
  v_from text := $a$  field_vis := public.resolve_profile_field_visibility(privacy_settings, 'location_visibility', 'location_public', 'public');$a$;
  v_to   text := $b$  -- Age (never the date of birth): opt-in via privacy_settings.age_visibility.
  IF profile_record.date_of_birth IS NOT NULL
     AND (is_owner OR privacy_settings ->> 'age_visibility' = 'public') THEN
    safe_data := safe_data || jsonb_build_object(
      'age', date_part('year', age(current_date, profile_record.date_of_birth))::int
    );
  END IF;

  field_vis := public.resolve_profile_field_visibility(privacy_settings, 'location_visibility', 'location_public', 'public');$b$;
  v_n int := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
begin
  if position('age_visibility' in v_src) > 0 then
    raise notice 'get_public_profile_safe already returns the opt-in age; skipping';
  elsif v_n <> 1 then
    raise exception 'expected exactly one location anchor in get_public_profile_safe, found %', v_n;
  else
    execute replace(v_src, v_from, v_to);
  end if;
end
$patch$;

-- Postconditions.
do $verify$
declare
  -- Comments stripped: the patch's own comment names age_visibility, so an
  -- unstripped search would pass with the gate deleted.
  v_src text := regexp_replace(
    pg_get_functiondef('api_private.get_public_profile_safe(uuid)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position($q$privacy_settings ->> 'age_visibility' = 'public'$q$ in v_src) = 0 then
    raise exception 'get_public_profile_safe does not gate the age on age_visibility';
  end if;
  if v_src ~* $re$'date_of_birth'\s*,\s*profile_record$re$ then
    raise exception 'get_public_profile_safe returns date_of_birth';
  end if;
end
$verify$;
