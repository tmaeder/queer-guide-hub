-- Venue dedup: one venue under two spellings, at one address, with one phone number.
--
-- THE REPORT (2026-12-20). Two Swiss saunas are each listed twice, and neither pair had
-- ever reached the dedup engine:
--   789d95e9 "Reno's Relax"       Brauerstrasse 16, Zurich   +41442916362  renos-relax.ch
--   a9a0b951 "Renos Relax Sauna"  Brauerstrasse 16, Zurich   +41442916362  renosrelax.ch
--   b5d44dcb "Mann-O-Mann"        St. Jakob-Strasse 91, St. Gallen  +41712445464  mann-o-mann.ch
--   da46ebaa "Man-O-Man Sauna"    St. Jakob-Strasse 91, St. Gallen  +41712445464  mann-o-mann.ch
-- Both pairs are under 20 m apart, same category, same phone. No dedup_review_queue row
-- has ever named either pair.
--
-- WHY NOTHING FOUND THEM. Every venue candidate generator keys on the NAME:
--   * same city + same despaced name:   renosrelax <> renosrelaxsauna, mannomann <> manomansauna
--   * same city + same core tokens:     {relax,reno,s} <> {relax,renos}, {mann,o} <> {man,o}
--   * same address + one core-token set CONTAINS the other (99991797489876): neither
--     contains the other, because an apostrophe split "Reno's" into two tokens and
--     "Mann"/"Man" is a spelling variant.
-- The write guard (resolve_content_identity) only looks at an identical despaced name,
-- so the second copy was inserted without complaint.
--
-- AND THE VENUE SWEEP WAS NOT RUNNING ANYWAY. dedup_venue_batch timed out on the same
-- 1000-row batch four times on 2026-12-19 (statement_timeout 45s) and auto-paused; its
-- cron was then removed by the nightly reconciler. Measured on that batch: one candidate
-- arm (shared Google place id) did not use the partial place-id index, because the join
-- also compared country_id and the planner chose content_identity_global_name instead --
-- a scan of every venue in the anchor's country per anchor, ~0.9 s warm and far more
-- cold. Adding the index's own predicate on the probed side lets the planner use
-- content_identity_google_place: 1000 anchors in 128 ms.
--
-- THE NEW IDENTITY RULE (api_private.venue_premises_contact_identity). A pair is one venue
-- when ALL of these hold:
--   1. same city_id and country_id, and the same category;
--   2. a shared CONTACT: the same E.164 phone, or the same website domain once "www."
--      and punctuation are removed (renos-relax.ch = renosrelax.ch). A domain only counts
--      while no more than two live venues carry it, so a chain's shared domain
--      (marriott.com 127 venues, hilton.com 99, linktr.ee 40) never corroborates;
--   3. the same PLACE: house numbers never disagree, unit numbers never disagree, and
--      when the only shared contact is a domain, api_private.same_venue_premises must
--      hold (same house number, one street key contains the other). With a shared phone
--      the street may be spelled differently -- "1508 North East 4th Avenue" / "1508 NE
--      4th Ave", "Monserrat, 9" / "9 Carrer de Montserrat" -- or be a scraped category
--      word ("Bars", "Lifestyle Shops"); 102 of 147 same-phone duplicates fail a street-key
--      containment test for exactly those reasons;
--   4. the same NAME FINGERPRINT: the core tokens (dedup_core_tokens already drops
--      "sauna", "bar", "club", articles and the city name) joined into one string, equal,
--      or one edit apart when both are >= 4 characters ("manno"/"mano"), with the same
--      digits ("SchwuZ (No.2)" is not "SchwuZ (No.3)"). Under 3 characters never matches;
--   5. no contradiction: different Google place ids or different phone numbers veto;
--      different domains veto unless the phone agrees.
--
-- MEASURED BEFORE WRITING THIS (all live venues, 2026-12-20).
--   Same city + same phone: 1,104 pairs. + same category + same fingerprint: 190.
--   + house numbers agree (40 vetoed, mostly relocations and sister venues): 147. All
--   147 read by hand as the same venue ("Ramrod" / "Club Ramrod Fort Lauderdale",
--   "The Stonewall Inn" / "Stonewall Inn", "Sauna Condal" / "Sauna Gay Condal").
--   Same city + same address + shared phone OR domain, names differ: 254, still mixed
--   (Hampton Inn / Homewood Suites share hilton.com and a phone). + same fingerprint:
--   54, all the same venue, most of them also in the phone set.
-- Most of these pairs share one core token, which the existing ladder refuses to
-- auto-merge on, so they sat in the review queue and were closed as "single_token_core".
-- A shared phone and place plus the same fingerprint is the evidence that token count
-- was a proxy for.
--
-- WHERE THE RULE IS USED.
--   * venue_pair_auto_eligible: returns true for such a pair, so the sweep and the
--     review autoapprover can merge it.
--   * run_dedup_truth_sweep (venue branch): a new candidate arm generates these pairs
--     and a new first-after-place-id rung labels them 'same_premises_contact' (0.96).
--   * resolve_content_identity (the insert/update guard): a new row at the same
--     premises with the same contact and fingerprint now resolves to the existing venue
--     instead of being inserted. Address-only candidates are eligible through this rule
--     ONLY -- same_venue_premises alone still never blocks an insert, because one
--     building holds many businesses.
--   * run_venue_premises_dedup: a dedicated job over the whole corpus (not a 1000-row
--     window), daily at 17:41 UTC, after the [02:00, 15:30) batch window. It merges through the reversible merge_venues. Only a human
--     'distinct' decision blocks a pair; machine rejections of these pairs were
--     "insufficient evidence" verdicts made before this rule existed.
--
-- The sweep body is patched from pg_get_functiondef with exactly-once anchors (the
-- convention for this function); an anchor found zero or several times aborts.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Domain key and the identity rule
-- ---------------------------------------------------------------------------
create or replace function api_private.venue_domain_key(p_domain text)
returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(regexp_replace(lower(btrim(coalesce(p_domain, ''))), '^www\.', ''), '[^a-z0-9.]', '', 'g'), '')
$$;

create or replace function api_private.venue_premises_contact_identity(a jsonb, b jsonb)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  v_ga text; v_gb text; v_pa text; v_pb text; v_da text; v_db text;
  v_ph boolean; v_dom boolean := false; v_na int; v_nb int;
  v_ca text; v_cb text; v_fa text; v_fb text; v_ha text; v_hb text; v_ua text; v_ub text;
begin
  if a is null or b is null then return false; end if;
  if coalesce(a->>'data_source', '') = 'refuge-restrooms' or coalesce(b->>'data_source', '') = 'refuge-restrooms' then
    return false;
  end if;
  if nullif(a->>'city_id', '') is null or a->>'city_id' is distinct from b->>'city_id' then return false; end if;
  if a->>'country_id' is distinct from b->>'country_id' then return false; end if;

  -- Contradictions veto everything below.
  v_ga := nullif(a#>>'{platform_ids,google}', ''); v_gb := nullif(b#>>'{platform_ids,google}', '');
  if v_ga is not null and v_gb is not null and v_ga <> v_gb then return false; end if;
  v_pa := nullif(btrim(a->>'phone_e164'), ''); v_pb := nullif(btrim(b->>'phone_e164'), '');
  if v_pa is not null and v_pb is not null and v_pa <> v_pb then return false; end if;
  v_ph := coalesce(v_pa = v_pb, false);
  v_ha := public.dedup_house_number(a->>'address'); v_hb := public.dedup_house_number(b->>'address');
  if v_ha is not null and v_hb is not null and v_ha <> v_hb then return false; end if;
  v_ua := (regexp_match(public.normalize_name(a->>'address'), '\m(?:suite|unit|floor|apt|apartment|room|local)\s+([a-z0-9-]+)'))[1];
  v_ub := (regexp_match(public.normalize_name(b->>'address'), '\m(?:suite|unit|floor|apt|apartment|room|local)\s+([a-z0-9-]+)'))[1];
  if v_ua is not null and v_ub is not null and v_ua <> v_ub then return false; end if;

  v_da := api_private.venue_domain_key(a->>'website_domain'); v_db := api_private.venue_domain_key(b->>'website_domain');
  if v_da is not null and v_db is not null and v_da <> v_db and not v_ph then return false; end if;
  if v_da is not null and v_da = v_db then
    select count(*) into v_na from public.venues v
     where v.duplicate_of_id is null and v.website_domain = lower(a->>'website_domain');
    select count(*) into v_nb from public.venues v
     where v.duplicate_of_id is null and v.website_domain = lower(b->>'website_domain');
    v_dom := v_na <= 2 and v_nb <= 2;
  end if;
  if not (v_ph or v_dom) then return false; end if;

  -- Where. With a shared PHONE the street may be spelled differently ("1508 North East
  -- 4th Avenue" / "1508 NE 4th Ave", "Monserrat, 9" / "9 Carrer de Montserrat") or be
  -- a scraped category word ("Bars", "Lifestyle Shops"): the house numbers only have to
  -- not disagree. A shared DOMAIN alone needs the same premises.
  if not v_ph and not api_private.same_venue_premises(a, b) then return false; end if;

  v_ca := coalesce(nullif(a->>'category', ''),
    (select v.category from public.venues v where v.id = nullif(a->>'id', '')::uuid));
  v_cb := coalesce(nullif(b->>'category', ''),
    (select v.category from public.venues v where v.id = nullif(b->>'id', '')::uuid));
  if v_ca is null or v_ca is distinct from v_cb then return false; end if;

  v_fa := array_to_string(public.dedup_core_tokens(a->>'name', a->>'city'), '');
  v_fb := array_to_string(public.dedup_core_tokens(b->>'name', b->>'city'), '');
  if coalesce(least(length(v_fa), length(v_fb)), 0) < 3 then return false; end if;
  -- Numbers in a name are identity: "SchwuZ (No.2)" is not "SchwuZ (No.3)".
  if regexp_replace(v_fa, '\D', '', 'g') <> regexp_replace(v_fb, '\D', '', 'g') then return false; end if;
  return v_fa = v_fb
      or (least(length(v_fa), length(v_fb)) >= 4 and extensions.levenshtein(v_fa, v_fb) <= 1);
end $$;

revoke all on function api_private.venue_domain_key(text) from public, anon, authenticated;
revoke all on function api_private.venue_premises_contact_identity(jsonb, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Auto-eligibility: the rule is sufficient on its own.
-- ---------------------------------------------------------------------------
create or replace function api_private.venue_pair_auto_eligible(keep_id uuid, drop_id uuid, reason text)
returns boolean language plpgsql stable set search_path = '' as $$
declare a jsonb;b jsonb;gid text;na text;nb text;ha text;hb text;
begin
 select document into a from api_private.content_identity_cache where entity_type='venue' and entity_id=keep_id;
 select document into b from api_private.content_identity_cache where entity_type='venue' and entity_id=drop_id;
 if a is null or b is null or a->>'country_id' is distinct from b->>'country_id' then return false; end if;
 -- Same premises + shared contact + same name fingerprint (99991797770653).
 if api_private.venue_premises_contact_identity(a,b) then return true; end if;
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
end $$;

-- ---------------------------------------------------------------------------
-- 3. Sweep: index-friendly place-id arm, new candidate arm, new reason rung.
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_fn  constant regprocedure := 'api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure;
  v_src text; v_n int;
  v_gid_old constant text := $s$   and b.document#>>'{platform_ids,google}'=a.document#>>'{platform_ids,google}'
   where nullif(a.document#>>'{platform_ids,google}','') is not null$s$;
  v_gid_new constant text := $s$   and b.document#>>'{platform_ids,google}'=a.document#>>'{platform_ids,google}'
   and nullif(b.document#>>'{platform_ids,google}','') is not null
   where nullif(a.document#>>'{platform_ids,google}','') is not null$s$;
  v_arm_old constant text := $s$ ), docs as materialized ($s$;
  v_arm_new constant text := $s$  union
  select a.entity_id,b.entity_id from anchors a join api_private.content_identity_cache b
   on b.entity_type='venue' and a.city_id=b.city_id and a.house_number=b.house_number and a.entity_id<>b.entity_id
   where api_private.venue_premises_contact_identity(a.document,b.document)
 ), docs as materialized ($s$;
  v_rung_old constant text := $s$ then 'google_place_id'
   when a.name_key<>b.name_key$s$;
  v_rung_new constant text := $s$ then 'google_place_id'
   when api_private.venue_premises_contact_identity(a.document,b.document) then 'same_premises_contact'
   when a.name_key<>b.name_key$s$;
  v_conf_old constant text := $s$case reason when 'google_place_id' then 0.99 $s$;
  v_conf_new constant text := $s$case reason when 'google_place_id' then 0.99 when 'same_premises_contact' then 0.96 $s$;
begin
  if position('same_premises_contact' in
      regexp_replace(pg_get_functiondef(v_fn), '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise notice 'sweep already patched';
    return;
  end if;

  v_src := pg_get_functiondef(v_fn);
  foreach v_n in array array[
      (length(v_src) - length(replace(v_src, v_gid_old, ''))) / length(v_gid_old),
      (length(v_src) - length(replace(v_src, v_arm_old, ''))) / length(v_arm_old),
      (length(v_src) - length(replace(v_src, v_rung_old, ''))) / length(v_rung_old),
      (length(v_src) - length(replace(v_src, v_conf_old, ''))) / length(v_conf_old)] loop
    if v_n <> 1 then
      raise exception 'run_dedup_truth_sweep patch anchor found % times, expected exactly once', v_n;
    end if;
  end loop;
  v_src := replace(v_src, v_gid_old, v_gid_new);
  v_src := replace(v_src, v_arm_old, v_arm_new);
  v_src := replace(v_src, v_rung_old, v_rung_new);
  v_src := replace(v_src, v_conf_old, v_conf_new);
  execute v_src;
end $patch$;

-- ---------------------------------------------------------------------------
-- 4. Write guard: a new copy at the same premises with the same contact and
--    fingerprint resolves to the existing venue.
-- ---------------------------------------------------------------------------
create or replace function api_private.resolve_content_identity(kind text, d jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r record; matches uuid[]:='{}'; nm text; norm text; street text; hn text; matches_source boolean; eligible boolean;
begin
 if kind not in ('event','venue') then raise exception 'Unsupported identity type'; end if;
 nm:=coalesce(d->>'name',d->>'title');norm:=public.dedup_despace(nm);
 street:=public.dedup_street_key(d->>'address');hn:=public.dedup_house_number(d->>'address');
 for r in select c.* from api_private.content_identity_cache c where c.entity_type=kind and c.entity_id is distinct from (d->>'id')::uuid
  and ((nullif(d->>'external_id','') is not null and api_private.provider_identity_key(d->>'data_source') not in ('unknown','manual') and coalesce(d->>'external_id','') !~ '^[a-zA-Z_-]+:[^:]+:[^:]+$' and
    c.source_slug=api_private.provider_identity_key(d->>'data_source') and c.source_entity_id=btrim(d->>'external_id'))
   or (c.city_id=(d->>'city_id')::uuid and ((kind='venue' and c.name_key=norm and length(norm)>=4)
      or (kind='event' and c.start_date=(d->>'start_date')::timestamptz)))
   -- Same premises or same phone, different spelling (99991797770653). Eligible only
   -- through venue_premises_contact_identity below, never through address or phone alone.
   or (kind='venue' and hn is not null and c.city_id=(d->>'city_id')::uuid and c.house_number=hn)
   or (kind='venue' and nullif(d->>'phone_e164','') is not null and c.city_id=(d->>'city_id')::uuid and c.document->>'phone_e164'=d->>'phone_e164'))
 loop
  matches_source:=coalesce(r.source_slug not in ('unknown','manual','') and coalesce(d->>'external_id','') !~ '^[a-zA-Z_-]+:[^:]+:[^:]+$' and nullif(d->>'external_id','')=r.source_entity_id and api_private.provider_identity_key(d->>'data_source')=r.source_slug,false);
  if nullif(d->>'country_id','') is not null and r.country_id is not null and (d->>'country_id')::uuid<>r.country_id then continue; end if;
  if kind='event' then
   if api_private.event_identity_conflicts(d,r.document) then continue; end if;
   if d->>'parent_event_id'=r.entity_id::text or r.document->>'parent_event_id'=d->>'id' then continue; end if;
   eligible:=matches_source or api_private.event_identity_reason(d,r.document) in ('event_identity_instant','event_verified_alias','festival_identity_range');
  else
   -- Shared phone/domain/name alone never merges a branch or a relocation.
   eligible:=matches_source
     or (r.city_id=(d->>'city_id')::uuid and r.name_key=norm and length(norm)>=4
         and (api_private.same_venue_premises(d,r.document) or api_private.venue_source_shell_matches(d,r.document)))
     or api_private.venue_premises_contact_identity(d,r.document);
   if not matches_source and nullif(d->>'phone_e164','') is not null and nullif(r.document->>'phone_e164','') is not null
      and d->>'phone_e164'<>r.document->>'phone_e164' then eligible:=false; end if;
   if d->>'data_source'='refuge-restrooms' or r.source_slug='refuge-restrooms' then eligible:=false; end if;
  end if;
  if eligible and not exists(select 1 from public.dedup_review_queue q where q.entity_type=kind and q.status='rejected'
    and least(q.keep_id,q.drop_id)=least((d->>'id')::uuid,r.entity_id) and greatest(q.keep_id,q.drop_id)=greatest((d->>'id')::uuid,r.entity_id)
    and q.decision_kind='human_distinct') then matches:=array_append(matches,r.entity_id); end if;
 end loop;
 if cardinality(matches)>1 then raise unique_violation using message='Multiple identity candidates require review',detail='candidate_ids='||matches::text,hint='Review existing candidates before creating another record.';end if;
 if cardinality(matches)=1 then return matches[1]; end if;
 return null; -- Ambiguity is not an identity.
end $$;

-- ---------------------------------------------------------------------------
-- 5. The dedicated job.
-- ---------------------------------------------------------------------------
create or replace function api_private.venue_premises_contact_pairs()
returns table(a_id uuid, b_id uuid, a_name text, b_name text)
language sql stable set search_path = '' as $$
  with live as materialized (
    select c.entity_id, c.city_id, c.house_number, c.document,
           nullif(btrim(c.document->>'phone_e164'), '') ph,
           api_private.venue_domain_key(c.document->>'website_domain') dk
      from api_private.content_identity_cache c
      join public.venues v on v.id = c.entity_id
     where c.entity_type = 'venue' and c.city_id is not null
       and v.duplicate_of_id is null and v.closed_at is null
       and coalesce(v.review_status, '') <> 'archived'
       and v.data_source is distinct from 'refuge-restrooms'),
  cand as (
    select a.entity_id aid, b.entity_id bid from live a
      join live b on a.city_id = b.city_id and a.ph = b.ph and a.entity_id < b.entity_id
    union
    select a.entity_id, b.entity_id from live a
      join live b on a.city_id = b.city_id and a.house_number = b.house_number and a.dk = b.dk
                 and a.entity_id < b.entity_id)
  select a.entity_id, b.entity_id, a.document->>'name', b.document->>'name'
    from cand k join live a on a.entity_id = k.aid join live b on b.entity_id = k.bid
   where api_private.venue_premises_contact_identity(a.document, b.document)
$$;
revoke all on function api_private.venue_premises_contact_pairs() from public, anon, authenticated;

create or replace function api_private.run_venue_premises_dedup(p_dry_run boolean default true, p_merge_cap integer default 200)
returns jsonb language plpgsql security definer set search_path = '' set jit = 'off' as $$
declare
  r record; v_keep uuid; v_drop uuid; v_res jsonb; v_audit uuid;
  v_pairs int := 0; v_merged int := 0; v_blocked int := 0; v_chained int := 0; v_errors int := 0;
  v_capped int := 0; v_first_error text; v_run bigint; v_auto uuid; v_merged_pairs jsonb := '[]';
begin
  perform public.assert_admin_or_internal();
  if not pg_try_advisory_xact_lock(hashtextextended('venue-premises-dedup', 81211)) then
    return jsonb_build_object('skipped', 'already_running');
  end if;
  if not p_dry_run and exists (select 1 from public.admin_automations a where a.slug = 'venue_premises_dedup' and not a.enabled) then
    return jsonb_build_object('skipped', 'paused');
  end if;
  if not p_dry_run then
    select id into v_auto from public.admin_automations where slug = 'venue_premises_dedup';
    insert into public.admin_automation_runs (automation_id, automation_slug, status, started_at)
    values (v_auto, 'venue_premises_dedup', 'running', clock_timestamp()) returning id into v_run;
  end if;

  for r in
    select p.a_id, p.b_id, p.a_name, p.b_name,
           va.quality_score aq, vb.quality_score bq, va.is_featured af, vb.is_featured bf,
           va.created_at ac, vb.created_at bc
      from api_private.venue_premises_contact_pairs() p
      join public.venues va on va.id = p.a_id
      join public.venues vb on vb.id = p.b_id
  loop
    v_pairs := v_pairs + 1;
    -- Only a human "these are different" decision blocks this rule.
    if exists (select 1 from public.dedup_review_queue q
                where q.entity_type = 'venue' and q.status = 'rejected' and q.decision_kind = 'human_distinct'
                  and least(q.keep_id, q.drop_id) = least(r.a_id, r.b_id)
                  and greatest(q.keep_id, q.drop_id) = greatest(r.a_id, r.b_id)) then
      v_blocked := v_blocked + 1; continue;
    end if;
    -- canonical pick: quality desc -> featured -> oldest (same as the sweep)
    if coalesce(r.aq, -1) > coalesce(r.bq, -1)
       or (coalesce(r.aq, -1) = coalesce(r.bq, -1) and coalesce(r.af, false) and not coalesce(r.bf, false))
       or (coalesce(r.aq, -1) = coalesce(r.bq, -1) and coalesce(r.af, false) = coalesce(r.bf, false) and r.ac <= r.bc)
    then v_keep := r.a_id; v_drop := r.b_id;
    else v_keep := r.b_id; v_drop := r.a_id; end if;
    if p_dry_run then continue; end if;
    if v_merged >= greatest(p_merge_cap, 0) then v_capped := v_capped + 1; continue; end if;
    if exists (select 1 from public.venues where id in (v_keep, v_drop) and duplicate_of_id is not null) then
      v_chained := v_chained + 1; continue;
    end if;
    begin
      v_res := public.merge_venues(v_keep, v_drop);
      v_audit := (v_res->>'audit_id')::uuid;
      v_merged := v_merged + 1;
      v_merged_pairs := v_merged_pairs || jsonb_build_array(jsonb_build_object('keep', v_keep, 'drop', v_drop));
      update public.dedup_review_queue set status = 'superseded', reviewed_at = now()
       where status = 'open' and entity_type = 'venue' and (keep_id = v_drop or drop_id = v_drop);
      perform public._dedup_write_corroboration_signal('venue', v_keep, v_drop, v_audit, 'same_premises_contact');
    exception when others then
      v_errors := v_errors + 1;
      if v_first_error is null then v_first_error := left(sqlerrm, 300); end if;
    end;
  end loop;

  if v_merged > 0 then perform public.collapse_entity_dup_chains('venue'); end if;

  v_res := jsonb_build_object('dry_run', p_dry_run, 'pairs', v_pairs, 'merged', v_merged,
    'blocked_human_distinct', v_blocked, 'chain_skipped', v_chained, 'capped', v_capped,
    'errors', v_errors, 'first_error', v_first_error,
    'pending', v_pairs - v_blocked - case when p_dry_run then 0 else v_merged + v_chained end,
    'merged_pairs', case when v_merged <= 50 then v_merged_pairs else null end);
  if not p_dry_run then
    update public.admin_automation_runs
       set status = case when v_errors > 0 then 'error' else 'success' end,
           finished_at = clock_timestamp(), items_examined = v_pairs, items_changed = v_merged,
           error = v_first_error, summary = v_res
     where id = v_run;
    update public.admin_automations
       set last_run_at = clock_timestamp(), last_run_status = case when v_errors > 0 then 'error' else 'success' end
     where id = v_auto;
  end if;
  return v_res;
end $$;
revoke all on function api_private.run_venue_premises_dedup(boolean, integer) from public, anon, authenticated;

create or replace function public.run_venue_premises_dedup(p_dry_run boolean default true, p_merge_cap integer default 200)
returns jsonb language sql set search_path = '' as $$
  select api_private.run_venue_premises_dedup(p_dry_run => $1, p_merge_cap => $2)
$$;
revoke all on function public.run_venue_premises_dedup(boolean, integer) from public, anon, authenticated;
grant execute on function public.run_venue_premises_dedup(boolean, integer) to service_role;

-- Sentinel. It does NOT rescan: the full pair scan reads every venue's identity
-- document and measured 33-56 s on prod, far past PostgREST's 8 s. It reports what the
-- last run saw instead, plus whether the cron exists, so "never ran" and "ran and found
-- nothing" stay distinguishable.
create or replace function public.venue_premises_dup_signals()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_last timestamptz; v_status text; v_enabled boolean; v_summary jsonb;
begin
  perform public.assert_admin_or_internal();
  select a.last_run_at, a.last_run_status, a.enabled into v_last, v_status, v_enabled
    from public.admin_automations a where a.slug = 'venue_premises_dedup';
  select r.summary into v_summary from public.admin_automation_runs r
   where r.automation_slug = 'venue_premises_dedup' and r.finished_at is not null
   order by r.started_at desc limit 1;
  return jsonb_build_object('probe_ok', true,
    'registered', v_enabled is not null, 'enabled', v_enabled,
    'cron_scheduled', exists (select 1 from cron.job j where j.jobname = 'venue_premises_dedup' and j.active),
    'last_run_at', v_last, 'last_run_status', v_status,
    'last_pairs', (v_summary->>'pairs')::int, 'last_merged', (v_summary->>'merged')::int,
    'last_pending', (v_summary->>'pending')::int, 'last_errors', (v_summary->>'errors')::int,
    'last_first_error', v_summary->>'first_error');
end $$;
revoke all on function public.venue_premises_dup_signals() from public, anon, authenticated;
grant execute on function public.venue_premises_dup_signals() to service_role;

-- ---------------------------------------------------------------------------
-- 6. Registry + crons.
-- ---------------------------------------------------------------------------
insert into public.admin_automations (slug, name, description, trigger, managed_by, action, conditions, enabled, schedule, auto_pause_threshold)
values ('venue_premises_dedup', 'Venue dedup: same premises + contact',
        'Merges venues at the same address with the same phone or website and the same name fingerprint (99991797770653).',
        '{"type":"schedule"}'::jsonb, 'system',
        jsonb_build_object('type', 'rpc', 'fn', 'run_venue_premises_dedup', 'jobname', 'venue_premises_dedup',
                           'command', 'set statement_timeout=''300s''; select public.run_venue_premises_dedup(false);'),
        '{}'::jsonb, true, '41 17 * * *', 3)
on conflict (slug) do update set action = excluded.action, enabled = true, schedule = excluded.schedule;

select cron.schedule('venue_premises_dedup', '41 17 * * *',
  $job$set statement_timeout='300s'; select public.run_venue_premises_dedup(false);$job$);

-- dedup_venue_batch auto-paused on 2026-12-19 after four statement timeouts on one batch
-- (the place-id arm fixed above). Re-enable it and recreate the cron the reconciler
-- removed: an rpc automation carries no action.command, so sync cannot do it.
update public.admin_automations set enabled = true, consecutive_failures = 0, lifecycle_state = 'active'
 where slug = 'dedup_venue_batch';
select cron.schedule('dedup_venue_batch', '22 * * * *',
  $job$set statement_timeout='45s'; select public.run_content_dedup_batch('venue');$job$);

-- ---------------------------------------------------------------------------
-- 7. Postconditions. The first merge pass is the cron's job, not this file's: the
--    full pair scan takes up to a minute on this instance and a migration that merges
--    54 venues inline would hold db push hostage to every one of them.
-- ---------------------------------------------------------------------------
do $verify$
begin
  -- P1: the rule recognises the reported Zurich pair (positive control).
  if not api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"Brauerstrasse 16, Zurich","name":"Reno''s Relax","city":"Zurich","category":"sauna","phone_e164":"+41442916362","website_domain":"renos-relax.ch"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"Brauerstrasse 16","name":"Renos Relax Sauna","city":"Zurich","category":"sauna","phone_e164":"+41442916362","website_domain":"renosrelax.ch"}'::jsonb) then
    raise exception 'P1 failed: identity rule refuses the reported Zurich pair';
  end if;
  -- P2: and the St. Gallen pair (one edit apart: manno / mano).
  if not api_private.venue_premises_contact_identity(
       '{"city_id":"c2","country_id":"k1","address":"St. Jakob-Strasse 91","name":"Mann-O-Mann","city":"St. Gallen","category":"sauna","phone_e164":"+41712445464"}'::jsonb,
       '{"city_id":"c2","country_id":"k1","address":"St. Jakob-Strasse 91, 9000 St. Gallen, Switzerland","name":"Man-O-Man Sauna","city":"St. Gallen","category":"sauna","phone_e164":"+41712445464"}'::jsonb) then
    raise exception 'P2 failed: identity rule refuses the reported St. Gallen pair';
  end if;
  -- P3: refuses two differently named businesses in one building that share a phone.
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Hampton Inn Downtown","city":"X","category":"hotel","phone_e164":"+15550000000"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Homewood Suites Downtown","city":"X","category":"hotel","phone_e164":"+15550000000"}'::jsonb) then
    raise exception 'P3 failed: identity rule accepts two differently named hotels';
  end if;
  -- P4: refuses a contradicting phone even when domain and name agree.
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Pieces Bar","city":"X","category":"bar","phone_e164":"+15550000000"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Pieces","city":"X","category":"bar","phone_e164":"+15550000001"}'::jsonb) then
    raise exception 'P4 failed: identity rule ignores a phone conflict';
  end if;
  -- P5: refuses a different category and a different house number.
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Pieces Bar","city":"X","category":"bar","phone_e164":"+15550000000"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Pieces","city":"X","category":"club","phone_e164":"+15550000000"}'::jsonb)
  or api_private.venue_premises_contact_identity(
       '{"city_id":"c1","country_id":"k1","address":"10 Main Street","name":"Pieces Bar","city":"X","category":"bar","phone_e164":"+15550000000"}'::jsonb,
       '{"city_id":"c1","country_id":"k1","address":"12 Main Street","name":"Pieces","city":"X","category":"bar","phone_e164":"+15550000000"}'::jsonb) then
    raise exception 'P5 failed: identity rule accepts a category or house-number disagreement';
  end if;
  -- P7: a shared phone tolerates a differently spelled street, never a different house
  -- number, and never a different number in the name.
  if not api_private.venue_premises_contact_identity(
       '{"city_id":"c3","country_id":"k2","address":"1508 North East 4th Avenue","name":"Ramrod","city":"Fort Lauderdale","category":"bar","phone_e164":"+19547638219"}'::jsonb,
       '{"city_id":"c3","country_id":"k2","address":"1508 NE 4th Ave, Fort Lauderdale","name":"Club Ramrod Fort Lauderdale","city":"Fort Lauderdale","category":"bar","phone_e164":"+19547638219"}'::jsonb) then
    raise exception 'P7 failed: shared phone + same number + different street spelling refused';
  end if;
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c3","country_id":"k2","address":"1508 NE 4th Ave","name":"Ramrod","city":"X","category":"bar","phone_e164":"+19547638219"}'::jsonb,
       '{"city_id":"c3","country_id":"k2","address":"1510 NE 4th Ave","name":"Ramrod","city":"X","category":"bar","phone_e164":"+19547638219"}'::jsonb)
  or api_private.venue_premises_contact_identity(
       '{"city_id":"c3","country_id":"k2","address":"Hasenheide","name":"SchwuZ (No.2)","city":"Berlin","category":"club","phone_e164":"+4930000"}'::jsonb,
       '{"city_id":"c3","country_id":"k2","address":"Dennewitzstrasse","name":"SchwuZ (No.3)","city":"Berlin","category":"club","phone_e164":"+4930000"}'::jsonb) then
    raise exception 'P7 failed: a different house number or a different number in the name was accepted';
  end if;
  -- P8: a shared domain WITHOUT a shared phone still needs the same premises.
  if api_private.venue_premises_contact_identity(
       '{"city_id":"c3","country_id":"k2","address":"1508 NE 4th Ave","name":"Ramrod","city":"X","category":"bar","website_domain":"ramrod-unique-test.example"}'::jsonb,
       '{"city_id":"c3","country_id":"k2","address":"Bars","name":"Ramrod","city":"X","category":"bar","website_domain":"ramrod-unique-test.example"}'::jsonb) then
    raise exception 'P8 failed: a shared domain alone accepted different premises';
  end if;
  -- P6: the sweep patch landed, the guard uses the rule, and both crons exist.
  if position('same_premises_contact' in regexp_replace(pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P6 failed: sweep does not carry the same_premises_contact rung';
  end if;
  if position('venue_premises_contact_identity' in regexp_replace(pg_get_functiondef('api_private.resolve_content_identity(text,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P6 failed: write guard does not use the premises-contact rule';
  end if;
  if (select count(*) from cron.job where jobname in ('venue_premises_dedup', 'dedup_venue_batch') and active) <> 2 then
    raise exception 'P6 failed: a venue dedup cron is missing';
  end if;
end $verify$;
