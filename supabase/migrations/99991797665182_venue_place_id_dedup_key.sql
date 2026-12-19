-- Venue dedup: a shared Google place id is a candidate key, but not proof.
--
-- Measured on prod 2026-12-18: 26 pairs of live venues share a
-- platform_ids.google value and none had ever been offered to the sweep or the
-- review queue ("My Bar" / "My Bar Roma", "Cud" / "Cud Night Bar",
-- "S.L.U.T. Club" / "Slut Club Hamburg", same address, same coordinates). The
-- venue candidate query keys on equal name_key, equal core_tokens, or the same
-- street plus a contained name with an equal category. A place id was a key only
-- across cities, and only when the name_key was already equal, so a same-city
-- pair whose names differ by a suffix ("Roma", "Night Bar") or a category
-- ("club" / "bar") was never examined.
--
-- The place id cannot be trusted on its own, which is why the gate changes in
-- the same file. venue_pair_auto_eligible returned TRUE for any same-country
-- place-id match before checking names, and the same 26 pairs show what that
-- would do once they become candidates:
--   * "Stark Bollock Naked (SBN)" / "Union Club Vauxhall": a night held at the
--     club, not the club.
--   * "Kabaret 3.0" / "Republik Club": a rename at C. Puebla 6.
--   * "XXX 2" / "XXX2 Madrid": Pelayo 2 vs Hortaleza 64, two addresses.
--   * "Café Glück" (Munich) / "Hotel Metropolitan" (Bologna): one id on two
--     unrelated places (blocked already by the country check).
-- So the place-id shortcut now needs the names to contain one another, no
-- "X @ Y" / "X at Y" party name on either side, and no conflicting house
-- numbers. A place-id pair that fails it falls through to the ordinary name and
-- premises rules, which send these to human review rather than merging them.
-- run_dedup_review_autoapprove re-checks this gate for venues, so the nightly
-- approver cannot merge them either.

create index if not exists content_identity_google_place
  on api_private.content_identity_cache (entity_type, (document #>> '{platform_ids,google}'))
  where nullif(document #>> '{platform_ids,google}', '') is not null;

create or replace function api_private.venue_pair_auto_eligible(keep_id uuid, drop_id uuid, reason text)
 returns boolean
 language plpgsql
 stable
 set search_path to ''
as $function$
declare a jsonb;b jsonb;gid text;na text;nb text;ha text;hb text;
begin
 select document into a from api_private.content_identity_cache where entity_type='venue' and entity_id=keep_id;
 select document into b from api_private.content_identity_cache where entity_type='venue' and entity_id=drop_id;
 if a is null or b is null or a->>'country_id' is distinct from b->>'country_id' then return false; end if;
 gid:=nullif(a#>>'{platform_ids,google}','');
 if gid is not null and gid=b#>>'{platform_ids,google}' then
  na:=public.dedup_despace(a->>'name'); nb:=public.dedup_despace(b->>'name');
  ha:=public.dedup_house_number(a->>'address'); hb:=public.dedup_house_number(b->>'address');
  if least(length(na),length(nb))>=3 and (position(na in nb)>0 or position(nb in na)>0)
   and coalesce(a->>'name','') !~* '\s(@|at)\s' and coalesce(b->>'name','') !~* '\s(@|at)\s'
   and (ha is null or hb is null or ha=hb) then
   return true;
  end if;
 end if;
 if public.dedup_despace(a->>'name')<>public.dedup_despace(b->>'name') and not api_private.venue_same_site_corroborated(keep_id,drop_id) and not (cardinality(public.dedup_core_tokens(a->>'name',a->>'city'))>=2 and public.dedup_core_tokens(a->>'name',a->>'city')=public.dedup_core_tokens(b->>'name',b->>'city')) then return false; end if;
 if a->>'city_id' is null or a->>'city_id' is distinct from b->>'city_id' then return false; end if;
 if nullif(a#>>'{platform_ids,google}','') is not null and nullif(b#>>'{platform_ids,google}','') is not null and a#>>'{platform_ids,google}'<>b#>>'{platform_ids,google}' then return false; end if;
 if nullif(a->>'phone_e164','') is not null and nullif(b->>'phone_e164','') is not null and a->>'phone_e164'<>b->>'phone_e164' then return false; end if;
 return api_private.venue_same_site_corroborated(keep_id,drop_id) or api_private.same_venue_premises(a,b) or api_private.venue_source_shell_matches(a,b) or api_private.venue_source_shell_matches(b,a);
end $function$;

-- Add the place-id arm to the sweep's venue candidate keys. Patched in place
-- from the live definition (the function is ~31k characters and other sessions
-- edit it), with an exactly-once anchor so a drifted body fails loudly here.
do $patch$
declare
  v_src text := pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure);
  v_anchor text := $a$  union
  select a.entity_id,b.entity_id from anchors a join api_private.content_identity_cache b
   on b.entity_type='venue' and a.country_id=b.country_id and a.name_key=b.name_key and a.entity_id<>b.entity_id$a$;
  v_arm text := $a$  union
  select a.entity_id,b.entity_id from anchors a join api_private.content_identity_cache b
   on b.entity_type='venue' and a.country_id=b.country_id and a.entity_id<>b.entity_id
   and b.document#>>'{platform_ids,google}'=a.document#>>'{platform_ids,google}'
   where nullif(a.document#>>'{platform_ids,google}','') is not null
$a$;
  v_n int;
begin
  if position(v_arm in v_src) > 0 then
    raise notice 'place-id arm already present';
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor);
  if v_n <> 1 then
    raise exception 'run_dedup_truth_sweep: expected the cross-city venue arm exactly once, found %', v_n;
  end if;
  execute replace(v_src, v_anchor, v_arm || v_anchor);
end
$patch$;

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_gate text := regexp_replace(pg_get_functiondef('api_private.venue_pair_auto_eligible(uuid,uuid,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position($a$and b.document#>>'{platform_ids,google}'=a.document#>>'{platform_ids,google}'$a$ in v_src) = 0 then
    raise exception 'P1 failed: place-id candidate arm missing from run_dedup_truth_sweep';
  end if;
  if position('ha is null or hb is null or ha=hb' in v_gate) = 0 then
    raise exception 'P2 failed: venue_pair_auto_eligible lost its house-number veto';
  end if;
end
$verify$;
