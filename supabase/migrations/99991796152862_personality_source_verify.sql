-- personality-source-verify: a machine attaches source evidence to people waiting
-- in the personality-publication queue; the admin who approves the case verifies it.
--
-- WHY. Publishing a person needs, per published field, a `verified` row in
-- personality_claim_sources whose value, identity and https source URL match the
-- current record. Admins were asked to supply that evidence by hand. The claim
-- guard deliberately refuses `verified` claims written by service_role
-- ("Automated services must submit pending personality evidence for editorial
-- review"), and that guard is NOT loosened here: a person's LGBTQ+ connection is
-- published only after a human has read the evidence.
--
-- WHAT THIS FILE DOES
--   1. personality_source_verify_candidates(): the work list (open cases), with
--      the fields, the fields already carrying verified evidence and the sources.
--   2. personality_source_verify_apply(): atomically writes drafted fields (only
--      where the current value fails the publication shape rules), PENDING claims
--      (reviewed_by = 'machine:personality-source-verify'), the source markers the
--      claim guard reads, the quotes in enrichment_status, and one
--      admin_review_repairs row per field. Refuses anything inconsistent.
--   3. Patches api_private.freigabe_personality by anchor: approving promotes the
--      person's machine-grounded pending claims to verified, reviewed_by = the
--      approving admin's id, in the same transaction, under the admin's JWT.
--   4. Registers the cron and the accuracy rule.
--
-- What counts as grounded is decided in the edge function by code (verbatim
-- substring of the fetched text; explicit LGBTQ+ term for the community fields),
-- never by the model's confidence.

begin;

create or replace function api_private.personality_source_verify_fingerprint(p jsonb)
returns text language sql immutable set search_path = '' as $$
  select md5(jsonb_build_array(
    api_private.personality_editorial_identity(p),
    p->'description', p->'lgbti_details', p->'lgbti_connection', p->'bio', p->'profession', p->'pronouns'
  )::text);
$$;
revoke all on function api_private.personality_source_verify_fingerprint(jsonb) from public, anon, authenticated;

create or replace function public.personality_source_verify_candidates(p_limit integer default 5)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.doc order by x.last_at nulls first), '[]'::jsonb)
  from (
    select p.enrichment_status->'personality_source_verify'->>'at' as last_at,
      jsonb_build_object(
        'id', p.id, 'name', p.name, 'wikidata_qid', p.wikidata_qid, 'birth_date', p.birth_date,
        'fingerprint', api_private.personality_source_verify_fingerprint(to_jsonb(p)),
        'fields', jsonb_build_object('description', p.description, 'lgbti_details', p.lgbti_details,
          'lgbti_connection', p.lgbti_connection, 'bio', p.bio, 'profession', p.profession, 'pronouns', p.pronouns),
        'verified', (select coalesce(jsonb_agg(f), '[]'::jsonb)
          from unnest(array['description','lgbti_details','lgbti_connection','bio','profession','pronouns']) f
          where api_private.personality_editorial_has_evidence(to_jsonb(p), f, f in ('description','lgbti_details','bio'))),
        'sources', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', s.id, 'slug', s.source_slug, 'entity_id', s.source_entity_id, 'url', s.source_url,
            'identity_match', s.raw->>'identity_match', 'decision', s.raw->>'decision',
            'connection_basis', s.raw->>'connection_basis') order by s.is_primary desc nulls last, s.first_seen_at), '[]'::jsonb)
          from public.personality_sources s where s.personality_id = p.id)
      ) as doc
    from public.personalities p
    where p.id in (select (c.item->>'entity_id')::uuid from public.admin_review_cases c
                   where c.active and c.item->>'queue_type' = 'personality-publication')
      and p.duplicate_of_id is null
      -- Done for this exact state: grounded, already verified, or three misses.
      -- coalesce: a person never visited has no stored fingerprint, and NOT(NULL) drops the row.
      and not coalesce(
        p.enrichment_status->'personality_source_verify'->>'fingerprint'
          = api_private.personality_source_verify_fingerprint(to_jsonb(p))
        and (p.enrichment_status->'personality_source_verify'->>'state' in ('grounded','already_verified')
             or coalesce((p.enrichment_status->'personality_source_verify'->>'attempts')::int, 0) >= 3
             or (p.enrichment_status->'personality_source_verify'->>'at')::timestamptz > now() - interval '1 day'),
        false)
    order by p.enrichment_status->'personality_source_verify'->>'at' nulls first
    limit greatest(1, least(coalesce(p_limit, 5), 20))
  ) x;
$$;
revoke all on function public.personality_source_verify_candidates(integer) from public, anon, authenticated;
grant execute on function public.personality_source_verify_candidates(integer) to service_role;

create or replace function public.personality_source_verify_apply(p_id uuid, p_result jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.personalities%rowtype;
  v_before jsonb;
  v_prev jsonb;
  v_state text := p_result->>'state';
  v_drafts jsonb := coalesce(p_result->'drafts', '{}'::jsonb);
  v_claim jsonb;
  v_field text;
  v_value text;
  v_basis text;
  v_src public.personality_sources%rowtype;
  v_fields jsonb := '{}'::jsonb;
  v_attempts integer;
  v_conf numeric;
  v_missing text;
  c_marker constant text := 'machine:personality-source-verify';
begin
  if v_state is null or v_state not in ('grounded','unsupported','no_source','already_verified') then
    raise exception 'personality_source_verify_apply: unknown state %', v_state;
  end if;
  select * into r from public.personalities where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  v_before := to_jsonb(r);
  if api_private.personality_source_verify_fingerprint(v_before) is distinct from p_result->>'fingerprint' then
    return jsonb_build_object('ok', false, 'error', 'stale');
  end if;
  v_prev := r.enrichment_status->'personality_source_verify';
  v_attempts := case when v_prev->>'fingerprint' = p_result->>'fingerprint'
                     then coalesce((v_prev->>'attempts')::int, 0) else 0 end + 1;

  if v_state = 'grounded' then
    perform set_config('app.actor', c_marker, true);

    -- Drafts replace a field only when it fails the publication shape rules.
    for v_field in select jsonb_object_keys(v_drafts) loop
      v_value := btrim(v_drafts->>v_field);
      if v_field not in ('description','lgbti_details','lgbti_connection') then
        raise exception 'personality_source_verify_apply: % cannot be drafted', v_field;
      end if;
      if (v_field = 'description' and length(btrim(coalesce(r.description,''))) between 120 and 240)
         or (v_field = 'lgbti_details' and length(btrim(coalesce(r.lgbti_details,''))) >= 80)
         or (v_field = 'lgbti_connection' and coalesce(r.lgbti_connection,'') in ('community_member','activist','ally','representation')) then
        raise exception 'personality_source_verify_apply: % already valid, not overwriting', v_field;
      end if;
      if (v_field = 'description' and length(v_value) not between 120 and 240)
         or (v_field = 'lgbti_details' and length(v_value) < 80)
         or (v_field = 'lgbti_connection' and v_value not in ('community_member','activist','ally','representation')) then
        raise exception 'personality_source_verify_apply: draft for % fails the publication rules', v_field;
      end if;
    end loop;
    if v_drafts <> '{}'::jsonb then
      update public.personalities set
        description      = coalesce(btrim(v_drafts->>'description'), description),
        lgbti_details    = coalesce(btrim(v_drafts->>'lgbti_details'), lgbti_details),
        lgbti_connection = coalesce(v_drafts->>'lgbti_connection', lgbti_connection)
      where id = p_id;
      select * into r from public.personalities where id = p_id;
    end if;

    for v_claim in select * from jsonb_array_elements(coalesce(p_result->'claims', '[]'::jsonb)) loop
      v_field := v_claim->>'field';
      if v_field not in ('description','lgbti_details','lgbti_connection','bio','profession','pronouns') then
        raise exception 'personality_source_verify_apply: unknown field %', v_field;
      end if;
      if v_claim->>'value' is distinct from (to_jsonb(r)->>v_field) then
        raise exception 'personality_source_verify_apply: claim for % does not match the current value', v_field;
      end if;
      if coalesce(v_claim->>'source_url','') !~ '^https://[^/[:space:]]+'
         or jsonb_typeof(v_claim->'quotes') <> 'array' or jsonb_array_length(v_claim->'quotes') = 0 then
        raise exception 'personality_source_verify_apply: claim for % needs an https source and quotes', v_field;
      end if;
      v_conf := least(greatest(coalesce((v_claim->>'confidence')::numeric, 0.8), 0), 1);

      if nullif(v_claim->>'source_id','') is not null then
        select * into v_src from public.personality_sources
        where id = (v_claim->>'source_id')::uuid and personality_id = p_id;
        if not found or v_src.source_url is distinct from v_claim->>'source_url' then
          raise exception 'personality_source_verify_apply: source for % does not belong to this person', v_field;
        end if;
      else
        -- An English Wikipedia article reached through the person's own Wikidata item.
        if v_claim->>'source_url' !~ '^https://en\.wikipedia\.org/wiki/' then
          raise exception 'personality_source_verify_apply: only Wikipedia sources may be added';
        end if;
        insert into public.personality_sources (personality_id, source_slug, source_entity_id, source_url, raw, confidence, is_primary)
        values (p_id, 'wikipedia', v_claim->>'source_url', v_claim->>'source_url',
                jsonb_build_object('added_by', c_marker), v_conf, false)
        on conflict (source_slug, source_entity_id) do nothing;
        select * into v_src from public.personality_sources
        where source_slug = 'wikipedia' and source_entity_id = v_claim->>'source_url';
        if v_src.personality_id is distinct from p_id then
          raise exception 'personality_source_verify_apply: % is attached to another person', v_claim->>'source_url';
        end if;
      end if;

      if coalesce(v_src.raw->>'identity_match', 'exact') <> 'exact' then
        raise exception 'personality_source_verify_apply: source identity for % is not exact', v_field;
      end if;
      v_basis := case when v_field = 'lgbti_connection' then case v_claim->>'value'
        when 'community_member' then 'identity' when 'activist' then 'activism'
        when 'ally' then 'allyship' when 'representation' then 'cultural_work' end end;
      if v_field = 'lgbti_connection' and v_src.raw->>'connection_basis' is not null
         and v_src.raw->>'connection_basis' <> v_basis then
        raise exception 'personality_source_verify_apply: source connection basis conflicts';
      end if;

      update public.personality_sources set raw = coalesce(raw, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
          'identity_match', case when raw ? 'identity_match' then null else 'exact' end,
          'source_title', case when nullif(btrim(raw->>'source_title'),'') is null
            then coalesce(nullif(btrim(v_claim->>'source_title'),''), v_claim->>'source_url') end,
          'reviewed_basis', case when nullif(btrim(raw->>'reviewed_basis'),'') is null
            then 'Verbatim quotes matched in the fetched source text by personality-source-verify; '
              || 'the claim becomes verified only when an admin approves the publication.' end,
          'connection_basis', case when v_basis is not null and raw->>'connection_basis' is null then v_basis end))
      where id = v_src.id
      returning * into v_src;

      insert into public.personality_claim_sources (personality_id, field_name, source_id, confidence,
        verification_status, checked_at, verified_value, verified_identity, verified_source_url,
        verified_language, reviewed_by)
      values (p_id, v_field, v_src.id, v_conf, 'pending', now(), v_claim->>'value',
        api_private.personality_editorial_identity(to_jsonb(r)), v_src.source_url,
        case when v_field in ('description','lgbti_details','bio') then 'en' end, c_marker)
      on conflict (personality_id, field_name, source_id) do update set
        confidence = excluded.confidence, checked_at = excluded.checked_at,
        verified_value = excluded.verified_value, verified_identity = excluded.verified_identity,
        verified_source_url = excluded.verified_source_url, verified_language = excluded.verified_language,
        reviewed_by = excluded.reviewed_by
      where public.personality_claim_sources.verification_status = 'pending'
        and (public.personality_claim_sources.reviewed_by is null
             or public.personality_claim_sources.reviewed_by = c_marker);

      v_fields := v_fields || jsonb_build_object(v_field, jsonb_build_object(
        'value', v_claim->>'value', 'quotes', v_claim->'quotes', 'url', v_src.source_url,
        'source_title', v_src.raw->>'source_title'));

      insert into public.admin_review_repairs (entity_type, entity_id, reason, previous_value, next_value)
      values ('personality', p_id, 'personality_source_verified',
        jsonb_build_object('field', v_field, 'value', v_before->>v_field),
        jsonb_build_object('field', v_field, 'value', v_claim->>'value', 'source_url', v_src.source_url,
          'quotes', v_claim->'quotes', 'claim', 'pending'));
    end loop;

    -- Every field the publication gate checks must now carry evidence for its current value.
    select string_agg(f, ', ') into v_missing
    from unnest(array['description','lgbti_details','lgbti_connection','bio','profession','pronouns']) f
    where (f in ('description','lgbti_details','lgbti_connection') or nullif(btrim(to_jsonb(r)->>f),'') is not null)
      and not api_private.personality_editorial_has_evidence(to_jsonb(r), f, f in ('description','lgbti_details','bio'))
      and not exists (select 1 from public.personality_claim_sources c
                      where c.personality_id = p_id and c.field_name = f and c.verification_status = 'pending'
                        and c.reviewed_by = c_marker and c.verified_value is not distinct from to_jsonb(r)->>f);
    if v_missing is not null then
      raise exception 'personality_source_verify_apply: no evidence for %', v_missing;
    end if;
  end if;

  update public.personalities set enrichment_status = jsonb_set(coalesce(enrichment_status, '{}'::jsonb),
    '{personality_source_verify}', jsonb_build_object(
      'at', now(), 'state', v_state, 'detail', p_result->'detail', 'attempts', v_attempts,
      'fingerprint', api_private.personality_source_verify_fingerprint(to_jsonb(r)), 'fields', v_fields), true)
  where id = p_id;

  return jsonb_build_object('ok', true, 'state', v_state, 'fields', v_fields);
end;
$$;
revoke all on function public.personality_source_verify_apply(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.personality_source_verify_apply(uuid, jsonb) to service_role;

-- Approve = verify. Patched by anchor so the live body is not restated.
do $$
declare
  v_src text;
  v_anchor text := E'  update public.personalities\n     set visibility          = ''public'',';
  v_hits integer;
  v_code text;
begin
  -- Checks run on the body with comments stripped; the raw body is what gets re-executed.
  select regexp_replace(pg_get_functiondef('api_private.freigabe_personality(uuid,boolean)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g') into v_code;
  if position('machine:personality-source-verify' in v_code) > 0 then
    raise notice 'freigabe_personality already promotes machine-grounded claims';
    return;
  end if;
  v_hits := (length(v_code) - length(replace(v_code, v_anchor, ''))) / length(v_anchor);
  if v_hits <> 1 then
    raise exception 'freigabe_personality: anchor found % times, expected 1', v_hits;
  end if;

  select pg_get_functiondef('api_private.freigabe_personality(uuid,boolean)'::regprocedure) into v_src;
  execute replace(v_src, v_anchor,
    E'  -- personality-source-verify: the approving admin verifies machine-grounded pending evidence.\n'
    || E'  update public.personality_claim_sources c\n'
    || E'     set verification_status = ''verified'', reviewed_by = auth.uid()::text, checked_at = now()\n'
    || E'    from public.personality_sources s\n'
    || E'   where c.personality_id = p_id and s.id = c.source_id and s.personality_id = p_id\n'
    || E'     and c.verification_status = ''pending'' and c.reviewed_by = ''machine:personality-source-verify''\n'
    || E'     and c.verified_value is not distinct from (to_jsonb(r) ->> c.field_name)\n'
    || E'     and c.verified_identity = api_private.personality_editorial_identity(to_jsonb(r))\n'
    || E'     and c.verified_source_url = s.source_url;\n\n'
    || v_anchor);
end $$;

insert into public.automation_accuracy_rules (reason, verifier)
values ('personality_source_verified', 'person') on conflict do nothing;

insert into public.admin_automations
  (slug, name, managed_by, trigger, description, action, schedule, enabled, conditions)
values (
  'personality_source_verify',
  'personality_source_verify',
  'system',
  '{"type":"schedule"}'::jsonb,
  'Attaches verbatim-quoted source evidence to people in the personality-publication queue as '
  || 'pending claims; an admin approval verifies them. Leaves unsupported cases blocked.',
  jsonb_build_object('type', 'cron', 'command', $cmd$
  SELECT net.http_post(
    url := 'https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/personality-source-verify',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'legacy_anon_key'),
      'x-internal-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')
    ),
    body := '{"batch_size":5}'::jsonb,
    timeout_milliseconds := 150000
  );
$cmd$),
  '17,47 * * * *',
  true,
  '[]'::jsonb
)
on conflict (slug) do update
  set action = excluded.action, schedule = excluded.schedule, description = excluded.description;

do $$
declare v_cmd text;
begin
  select public.admin_automation_effective_command('personality_source_verify',
    (select action->>'command' from public.admin_automations where slug = 'personality_source_verify')) into v_cmd;
  if v_cmd is null or btrim(v_cmd) = '' then
    raise exception 'personality_source_verify: effective command resolved empty';
  end if;
  perform cron.unschedule('personality_source_verify')
  where exists (select 1 from cron.job where jobname = 'personality_source_verify');
  perform cron.schedule('personality_source_verify', '17,47 * * * *', v_cmd);
end $$;

do $verify$
declare v_src text;
begin
  select regexp_replace(pg_get_functiondef('api_private.freigabe_personality(uuid,boolean)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g') into v_src;
  if position('machine:personality-source-verify' in v_src) = 0
     or position('machine:personality-source-verify' in v_src) > position('set visibility          = ''public''' in v_src) then
    raise exception 'postcondition: freigabe_personality must promote machine claims before publishing';
  end if;
  if has_function_privilege('anon', 'public.personality_source_verify_apply(uuid,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.personality_source_verify_apply(uuid,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.personality_source_verify_candidates(integer)', 'execute') then
    raise exception 'postcondition: personality_source_verify functions must be service_role only';
  end if;
  if not exists (select 1 from cron.job where jobname = 'personality_source_verify' and command like '%automation_http_post%') then
    raise exception 'postcondition: personality_source_verify cron missing or not run-tracked';
  end if;
  if not exists (select 1 from public.automation_accuracy_rules where reason = 'personality_source_verified') then
    raise exception 'postcondition: accuracy rule missing';
  end if;
end $verify$;

commit;
