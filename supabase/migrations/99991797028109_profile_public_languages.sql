-- Show a member's spoken languages on their public profile.
--
-- profiles.languages (ISO codes, text[]) was editable but never returned by
-- get_public_profile_safe, so nobody but the owner could see it. It now rides
-- in the same block as occupation and education and follows the same
-- visibility setting (interests_visibility, default 'community'). No new
-- privacy key: a member who already hides occupation/education hides this too.
--
-- Patched from the live definition with an exactly-once anchor, not restated
-- (the function has been patched by string surgery since 20260910172218, so a
-- restatement from any one file would revert those patches).
-- The client-side preview mirror is src/lib/profileLens.ts; keep them in step.

do $patch$
declare
  v_src  text := pg_get_functiondef('api_private.get_public_profile_safe(uuid)'::regprocedure);
  v_from text := $a$      'occupation', profile_record.occupation,
      'education', profile_record.education
    );$a$;
  v_to   text := $b$      'occupation', profile_record.occupation,
      'education', profile_record.education,
      'languages', profile_record.languages
    );$b$;
  v_n int := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
begin
  if position(v_to in v_src) > 0 then
    raise notice 'get_public_profile_safe already returns languages; skipping';
  elsif v_n <> 1 then
    raise exception 'expected exactly one occupation/education anchor in get_public_profile_safe, found %', v_n;
  else
    execute replace(v_src, v_from, v_to);
  end if;
end
$patch$;

-- Postcondition: the live function returns languages inside the same
-- visibility block as education. Comments are stripped first so prose in the
-- body cannot satisfy (or confuse) the position checks.
do $verify$
declare
  v_src text := regexp_replace(
    pg_get_functiondef('api_private.get_public_profile_safe(uuid)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  v_block int := position('interests_visibility' in v_src);
  v_lang  int := position('''languages'', profile_record.languages' in v_src);
  v_ident int := position('identity_visibility' in v_src);
begin
  if v_lang = 0 then
    raise exception 'get_public_profile_safe does not return languages';
  end if;
  if not (v_block > 0 and v_lang > v_block and v_lang < v_ident) then
    raise exception 'languages is not inside the interests_visibility block of get_public_profile_safe';
  end if;
end
$verify$;
