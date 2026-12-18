-- Organisation staging: a standing commit step for approved rows from any
-- source.
--
-- Until now only two sources could ever publish an organisation from staging:
-- GayOut (commit_gayout_staging_batch, bound to a running weekly run) and
-- OutXOut (outxout_commit_batch). Every other organisation in the corpus came
-- from a one-off import session. So an approved organisation row from any
-- other source (Europlus, Lavender Atlas, PridePlaces, flyer scans) stayed
-- pending forever, and approving it in the inbox did nothing. Measured
-- 2026-12-18: 11 such rows a person had approved (10 Europlus, 1 Lavender
-- Atlas).
--
-- api_private.commit_organization_staging_item(id, actor) decides one row:
--   hold   (back to Review with a reason) when
--            * the name is empty, or the country cannot be resolved;
--            * the source itself marks the organisation inactive;
--            * the row is linked to an organisation that no longer exists;
--            * several live organisations share its website domain;
--            * an organisation with the same name exists in the same country
--              but not provably in the same city;
--            * the organisation it would merge into is in another country.
--   merge  (gap-fill only, through merge_gap_patch / merge_gap_write) into
--            * the organisation the row is already linked to, or
--            * the one live organisation with its website domain, or
--            * the one live organisation with the same name, country and city.
--   insert through org_mint (the Business Spine's create path) when nothing
--          shares its name in that country or its website domain.
-- Social-network links (Facebook, Instagram, ...) never count as the website.
-- The row's own verdicts are never changed; a hold only moves it to Review.
--
-- api_private.commit_organization_staging_batch(limit) commits eligible rows:
-- target organizations, disposition pending, validation approved, review
-- auto or approved, source not gayout or outxout (those keep their own
-- commit), no live ingestion lease. It runs every 15 minutes (registry row
-- organization_staging_commit + pg_cron).

create or replace function api_private.organization_staging_social_host(p_url text)
returns text
language sql
immutable
set search_path = ''
as $fn$
  select case
    when d ~ '(^|\.)(facebook\.com|fb\.com)$' then 'facebook'
    when d ~ '(^|\.)instagram\.com$' then 'instagram'
    when d ~ '(^|\.)(twitter\.com|x\.com)$' then 'twitter'
    when d ~ '(^|\.)tiktok\.com$' then 'tiktok'
    when d ~ '(^|\.)(youtube\.com|youtu\.be)$' then 'youtube'
    when d ~ '(^|\.)(linktr\.ee|t\.me|linkedin\.com|threads\.net|bsky\.app|meetup\.com|eventbrite\.[a-z.]+)$' then 'other'
  end
  from (select public.org_normalize_domain(p_url) as d) x
$fn$;

create or replace function api_private.commit_organization_staging_item(p_id uuid, p_actor text)
returns table (staging_id uuid, organization_id uuid, action text, reason text)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  s public.ingestion_staging;
  n jsonb;
  loc jsonb;
  v_name text;
  v_web text;
  v_dom text;
  v_social jsonb := '{}'::jsonb;
  v_country uuid;
  v_city uuid;
  v_target uuid;
  v_hits int;
  v_reason text;
  v_role text;
  v_old public.organizations;
  v_donor jsonb;
  v_patch jsonb;
  u text;
  k text;
begin
  select * into s from public.ingestion_staging where id = p_id for update;
  if not found or s.target_table <> 'organizations' or s.disposition <> 'pending'
     or s.ai_validation_status <> 'approved' or s.review_status not in ('auto', 'approved') then
    return;
  end if;

  n := coalesce(s.normalized_data, '{}'::jsonb);
  loc := coalesce(n->'location', '{}'::jsonb);
  v_name := nullif(btrim(coalesce(n->>'name', n->>'title')), '');

  -- Website: the first non-social URL; social URLs go to the social map.
  for u in
    select x from (
      select coalesce(n#>>'{contacts,website}', n->>'website') as x, 0 as o
      union all
      select value, 1 from jsonb_array_elements_text(case when jsonb_typeof(n->'urls') = 'array' then n->'urls' else '[]'::jsonb end)
    ) t where nullif(btrim(x), '') is not null and x ~* '^https?://' order by o
  loop
    k := api_private.organization_staging_social_host(u);
    if k is null then
      if v_web is null then v_web := u; end if;
    elsif k <> 'other' and not v_social ? k then
      v_social := v_social || jsonb_build_object(k, u);
    end if;
  end loop;
  v_dom := public.org_normalize_domain(v_web);

  v_country := public.resolve_country_from_text(loc->>'country', loc->>'city');
  if v_country is not null and nullif(btrim(loc->>'city'), '') is not null then
    v_city := public.city_pick_in_country(v_country, loc->>'city', null, true);
    if v_city is not null and loc->>'lat' is not null and loc->>'lng' is not null and exists (
      select 1 from public.cities c
      where c.id = v_city and c.latitude is not null and c.longitude is not null
        and 6371 * 2 * asin(sqrt(least(1.0,
          power(sin(radians(c.latitude - (loc->>'lat')::double precision) / 2), 2)
          + cos(radians(c.latitude)) * cos(radians((loc->>'lat')::double precision))
          * power(sin(radians(c.longitude - (loc->>'lng')::double precision) / 2), 2)))) > 50
    ) then
      v_city := null;
    end if;
  end if;

  if v_name is null then
    v_reason := 'organisation name is empty';
  elsif v_country is null then
    v_reason := 'country could not be resolved';
  elsif coalesce((n#>>'{metadata,inactive_signal}')::boolean, false) then
    v_reason := 'the source marks this organisation inactive';
  end if;

  if v_reason is null and s.target_record_id is not null then
    select coalesce(o.duplicate_of_id, o.id) into v_target from public.organizations o where o.id = s.target_record_id;
    if v_target is null then v_reason := 'the linked organisation no longer exists'; end if;
  end if;

  if v_reason is null and v_target is null and v_dom is not null then
    select count(*), min(o.id::text)::uuid into v_hits, v_target
    from public.organizations o
    where o.duplicate_of_id is null
      and public.org_normalize_domain(coalesce(o.website_domain, o.website)) = v_dom;
    if v_hits > 1 then
      v_reason := 'several organisations share this website (' || v_dom || ')';
      v_target := null;
    end if;
  end if;

  if v_reason is null and v_target is null then
    select count(*), min(o.id::text)::uuid into v_hits, v_target
    from public.organizations o
    where o.duplicate_of_id is null
      and o.country_id = v_country
      and lower(btrim(o.name)) = lower(v_name);
    if v_hits = 1 and (v_city is null or (select o.city_id from public.organizations o where o.id = v_target) is distinct from v_city) then
      v_reason := 'an organisation with this name exists in this country, not provably in the same city';
      v_target := null;
    elsif v_hits > 1 then
      v_reason := 'several organisations with this name exist in this country';
      v_target := null;
    end if;
  end if;

  if v_reason is null and v_target is not null then
    select * into v_old from public.organizations where id = v_target for update;
    if v_old.country_id is not null and v_old.country_id <> v_country then
      v_reason := 'the matching organisation is in another country';
    end if;
  end if;

  if v_reason is not null then
    update public.ingestion_staging
    set review_status = 'pending_review', error_message = 'E_ORG_COMMIT_HOLD: ' || v_reason, updated_at = now()
    where id = s.id;
    insert into public.ingestion_events (staging_id, stage, actor, old_status, new_status, payload)
    values (s.id, 'commit', p_actor, s.review_status, 'pending_review', jsonb_build_object('hold', v_reason));
    return query select s.id, null::uuid, 'hold'::text, v_reason;
    return;
  end if;

  v_donor := jsonb_strip_nulls(jsonb_build_object(
    'description', nullif(btrim(n->>'description'), ''),
    'website', v_web,
    'email', nullif(btrim(coalesce(n#>>'{contacts,email}', n->>'email')), ''),
    'phone', nullif(btrim(coalesce(n#>>'{contacts,phone}', n->>'phone')), ''),
    'address', nullif(btrim(loc->>'address'), '')));

  if v_target is null then
    v_role := case
      when jsonb_typeof(n->'roles') = 'array' and (n->'roles'->>0) = any (array['venue','publisher','seller','support','organizer','community'])
        then n->'roles'->>0
      else 'community' end;
    v_target := public.org_mint(v_name, v_web, v_city, v_country, null, v_role,
      jsonb_build_object(coalesce(s.source_name, s.source_type), jsonb_build_object(
        'source_id', s.source_entity_id, 'staging_id', s.id,
        'url', coalesce(n#>>'{metadata,url}', n#>>'{metadata,source_url}'))),
      'active');
    update public.organizations o
    set social = case when v_social = '{}'::jsonb then o.social else coalesce(o.social, '{}'::jsonb) || v_social end,
        description = coalesce(o.description, v_donor->>'description'),
        email = coalesce(o.email, v_donor->>'email'),
        phone = coalesce(o.phone, v_donor->>'phone'),
        address = coalesce(o.address, v_donor->>'address')
    where o.id = v_target;
    action := 'inserted';
  else
    v_patch := public.merge_gap_patch('organization', to_jsonb(v_old), v_donor);
    perform public.merge_gap_write('organizations', v_target, v_patch);
    update public.organizations o
    set country_id = coalesce(o.country_id, v_country),
        city_id = coalesce(o.city_id, v_city),
        social = case when v_social = '{}'::jsonb then o.social else v_social || coalesce(o.social, '{}'::jsonb) end,
        field_provenance = coalesce(o.field_provenance, '{}'::jsonb) || jsonb_build_object(coalesce(s.source_name, s.source_type),
          jsonb_build_object('source_id', s.source_entity_id, 'staging_id', s.id,
            'url', coalesce(n#>>'{metadata,url}', n#>>'{metadata,source_url}'))),
        updated_at = now()
    where o.id = v_target;
    action := 'updated';
  end if;

  update public.ingestion_staging
  set disposition = action, target_record_id = v_target, processed_at = now(), updated_at = now(), error_message = null
  where id = s.id;
  insert into public.ingestion_events (staging_id, stage, actor, old_status, new_status, payload)
  values (s.id, 'commit', p_actor, 'pending', action, jsonb_build_object('organization_id', v_target, 'website', v_web));

  return query select s.id, v_target, action, null::text;
end
$fn$;

create or replace function api_private.commit_organization_staging_batch(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  r record;
  res record;
  v_inserted int := 0;
  v_updated int := 0;
  v_held int := 0;
  v_failed int := 0;
  v_done uuid[] := '{}';
begin
  if not pg_try_advisory_xact_lock(hashtext('organization_staging_commit')) then
    return jsonb_build_object('skipped', 'already_running');
  end if;
  perform set_config('app.ingestion_defer_dispatch', 'on', true);

  for r in
    select s.id
    from public.ingestion_staging s
    where s.target_table = 'organizations'
      and s.disposition = 'pending'
      and s.ai_validation_status = 'approved'
      and s.review_status in ('auto', 'approved')
      and coalesce(s.source_name, s.source_type, '') not in ('gayout', 'outxout')
      and not exists (
        select 1 from api_private.ingestion_domain_queue q
        where q.staging_id = s.id and q.lease_expires_at > now())
    order by s.created_at, s.id
    limit greatest(1, least(coalesce(p_limit, 20), 100))
  loop
    begin
      for res in select * from api_private.commit_organization_staging_item(r.id, 'organization-staging-commit') loop
        if res.action = 'inserted' then v_inserted := v_inserted + 1; v_done := v_done || r.id;
        elsif res.action = 'updated' then v_updated := v_updated + 1; v_done := v_done || r.id;
        elsif res.action = 'hold' then v_held := v_held + 1;
        end if;
      end loop;
    exception when others then
      v_failed := v_failed + 1;
      update public.ingestion_staging
      set review_status = 'pending_review', error_message = 'E_ORG_COMMIT_FAILED: ' || sqlerrm, updated_at = now()
      where id = r.id;
      insert into public.ingestion_events (staging_id, stage, actor, new_status, payload)
      values (r.id, 'commit', 'organization-staging-commit', 'pending_review', jsonb_build_object('error', sqlerrm));
    end;
  end loop;

  -- Close the single-row inbox cases of committed rows once the inbox no
  -- longer lists them (admin_review_item is expensive: only these rows).
  with mine as materialized (
    select c.id, (c.item->>'id')::uuid as sid
    from public.admin_review_cases c
    where c.active and c.family = 'record' and c.item->>'queue_type' = 'staging'
      and c.item->>'id' = any (select x::text from unnest(v_done) x)
      and jsonb_typeof(c.members) = 'array' and jsonb_array_length(c.members) = 1
  ), gone as materialized (
    select m.id from mine m where public.admin_review_item('staging', m.sid) is null
  )
  update public.admin_review_cases c set active = false, updated_at = now()
  where c.id in (select g.id from gone g);

  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'held', v_held, 'failed', v_failed);
end
$fn$;

revoke all on function api_private.organization_staging_social_host(text) from public, anon, authenticated;
revoke all on function api_private.commit_organization_staging_item(uuid, text) from public, anon, authenticated;
revoke all on function api_private.commit_organization_staging_batch(integer) from public, anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('organization_staging_commit', 'Commit approved organisation staging rows',
  'Publish approved organisation staging rows from any source without its own commit step: merge into the linked organisation, the one with the same website domain, or the one with the same name, country and city; otherwise create; send anything ambiguous back to Review with a reason.',
  'system', true, '{"type":"schedule"}', '[]',
  '{"fn":"api_private.commit_organization_staging_batch","type":"cron","command":"set statement_timeout=''110s''; select api_private.commit_organization_staging_batch(20);","jobname":"organization_staging_commit"}',
  '7-59/15 * * * *')
on conflict (slug) do nothing;

select cron.schedule('organization_staging_commit', '7-59/15 * * * *',
  $c$set statement_timeout='110s'; select api_private.commit_organization_staging_batch(20);$c$);

select api_private.commit_organization_staging_batch(50);

do $verify$
declare
  v_bad int;
begin
  -- P1: no eligible approved row is left uncommitted and un-held.
  select count(*) into v_bad
  from public.ingestion_staging s
  where s.target_table = 'organizations'
    and s.disposition = 'pending'
    and s.ai_validation_status = 'approved'
    and s.review_status in ('auto', 'approved')
    and coalesce(s.source_name, s.source_type, '') not in ('gayout', 'outxout')
    and not exists (select 1 from api_private.ingestion_domain_queue q where q.staging_id = s.id and q.lease_expires_at > now());
  if v_bad <> 0 then
    raise exception 'P1 failed: % approved organisation rows neither committed nor held', v_bad;
  end if;

  -- P2: every row this step committed points at a live organisation.
  select count(*) into v_bad
  from public.ingestion_staging s
  join public.ingestion_events e on e.staging_id = s.id and e.actor = 'organization-staging-commit' and e.stage = 'commit'
  where s.disposition in ('inserted', 'updated')
    and not exists (select 1 from public.organizations o where o.id = s.target_record_id and o.duplicate_of_id is null);
  if v_bad <> 0 then
    raise exception 'P2 failed: % committed rows do not point at a live organisation', v_bad;
  end if;

  -- P3: social links never become the website.
  if api_private.organization_staging_social_host('https://www.facebook.com/x') is distinct from 'facebook'
     or api_private.organization_staging_social_host('https://www.instagram.com/x/') is distinct from 'instagram'
     or api_private.organization_staging_social_host('https://www.rubclub.de/') is not null then
    raise exception 'P3 failed: social host detection';
  end if;

  -- P4: the recurring job exists and matches its registry row.
  if not exists (
    select 1 from cron.job j join public.admin_automations a on a.slug = j.jobname
    where j.jobname = 'organization_staging_commit' and j.active and a.enabled
      and j.command = a.action->>'command' and j.schedule = a.schedule
  ) then
    raise exception 'P4 failed: organization_staging_commit job missing or drifted from its registry row';
  end if;

  -- P6: no row failed inside the commit. A failure sends the row to Review,
  -- which P1 alone cannot tell apart from a deliberate hold.
  select count(*) into v_bad
  from public.ingestion_events e
  where e.actor = 'organization-staging-commit' and e.stage = 'commit'
    and e.payload ? 'error' and e.created_at >= now();
  if v_bad <> 0 then
    raise exception 'P6 failed: % rows failed inside the organisation commit', v_bad;
  end if;

  -- P5: not callable by anon or authenticated.
  if has_function_privilege('anon', 'api_private.commit_organization_staging_batch(integer)', 'execute')
     or has_function_privilege('authenticated', 'api_private.commit_organization_staging_item(uuid, text)', 'execute') then
    raise exception 'P5 failed: commit functions are callable by anon or authenticated';
  end if;
end
$verify$;
