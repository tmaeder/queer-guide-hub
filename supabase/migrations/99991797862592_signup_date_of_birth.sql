-- Signup asks for a date of birth; handle_new_user stores it and refuses an
-- account whose stated age is under 18.
--
-- Until now the only age statement was a checkbox ("I confirm I am 18 or
-- older"), recorded as age_confirmed_at. The signup form now also sends
-- raw_user_meta_data.date_of_birth (YYYY-MM-DD). The form refuses under-18s
-- itself, but that runs in the browser and can be bypassed, so the trigger
-- enforces it too: raising here aborts the auth.users insert, so no account
-- is created.
--
-- Only a PRESENT date is checked. OAuth signups (Apple, when re-enabled) send
-- none, and an existing account is never touched. A value that is not a
-- YYYY-MM-DD string is ignored rather than cast, because a cast error would
-- abort signup for a malformed value, which is bookkeeping, not an age check.
--
-- The function is patched from pg_get_functiondef rather than restated, so
-- any later change to its body is kept.

do $patch$
declare
  v_src text := pg_get_functiondef('public.handle_new_user'::regproc);
  v_dob_decl constant text := E'  v_avatar jsonb := NULL;\n';
  v_begin constant text := E'BEGIN\n  -- ── Username';
  v_cols constant text := E'    age_confirmed_at,\n    privacy_settings\n  )';
  v_vals constant text := E'    NULLIF(v_meta->>''age_confirmed_at'', '''')::timestamptz,\n    jsonb_build_object(''profile_visibility'', ''community'')';
  v_upd constant text := E'    age_confirmed_at = COALESCE(public.profiles.age_confirmed_at, EXCLUDED.age_confirmed_at);';
begin
  if position('v_dob date' in v_src) > 0 then
    raise notice 'handle_new_user already stores date_of_birth; nothing to do';
    return;
  end if;

  -- Each anchor must occur exactly once, or the patch is refused.
  if (length(v_src) - length(replace(v_src, v_dob_decl, ''))) / length(v_dob_decl) <> 1
     or (length(v_src) - length(replace(v_src, v_begin, ''))) / length(v_begin) <> 1
     or (length(v_src) - length(replace(v_src, v_cols, ''))) / length(v_cols) <> 1
     or (length(v_src) - length(replace(v_src, v_vals, ''))) / length(v_vals) <> 1
     or (length(v_src) - length(replace(v_src, v_upd, ''))) / length(v_upd) <> 1 then
    raise exception 'handle_new_user changed shape; patch anchors not found exactly once';
  end if;

  v_src := replace(v_src, v_dob_decl, v_dob_decl ||
    E'  -- Only a well-formed YYYY-MM-DD is read; anything else is ignored.\n' ||
    E'  v_dob date := CASE WHEN v_meta->>''date_of_birth'' ~ ''^\\d{4}-\\d{2}-\\d{2}$''\n' ||
    E'                     THEN (v_meta->>''date_of_birth'')::date END;\n');

  v_src := replace(v_src, v_begin,
    E'BEGIN\n' ||
    E'  -- ── Age ───────────────────────────────────────────────────────────────\n' ||
    E'  -- The signup form refuses under-18s; this is the check it cannot skip.\n' ||
    E'  IF v_dob IS NOT NULL AND v_dob > (current_date - interval ''18 years'')::date THEN\n' ||
    E'    RAISE EXCEPTION ''You must be 18 or older to join Queer Guide.''\n' ||
    E'      USING ERRCODE = ''check_violation'';\n' ||
    E'  END IF;\n\n' ||
    E'  -- ── Username');

  v_src := replace(v_src, v_cols, E'    age_confirmed_at,\n    date_of_birth,\n    privacy_settings\n  )');
  v_src := replace(v_src, v_vals,
    E'    NULLIF(v_meta->>''age_confirmed_at'', '''')::timestamptz,\n    v_dob,\n    jsonb_build_object(''profile_visibility'', ''community'')');
  v_src := replace(v_src, v_upd,
    E'    age_confirmed_at = COALESCE(public.profiles.age_confirmed_at, EXCLUDED.age_confirmed_at),\n' ||
    E'    date_of_birth = COALESCE(public.profiles.date_of_birth, EXCLUDED.date_of_birth);');

  execute v_src;
end
$patch$;

-- Postconditions: the live function stores the date and refuses under-18s.
do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('public.handle_new_user'::regproc), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('v_dob date' in v_src) = 0
     or position('date_of_birth = COALESCE(public.profiles.date_of_birth' in v_src) = 0
     or position(E'    v_dob,\n' in v_src) = 0
     or position('interval ''18 years''' in v_src) = 0
     or position('RAISE EXCEPTION ''You must be 18 or older' in v_src) = 0 then
    raise exception 'handle_new_user does not store and check date_of_birth';
  end if;
end
$verify$;
