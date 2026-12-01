-- Rule accuracy (automation quality, part B). Design: docs/plans/2026-12-01-automation-quality-design.md
set local lock_timeout='5s';

create table if not exists public.automation_rules (
  reason text primary key,
  verifier text not null check (verifier in ('sql','person')),
  enabled boolean not null default true
);
create table if not exists public.automation_accuracy_samples (
  id bigint generated always as identity primary key,
  reason text not null references public.automation_rules(reason),
  repair_id bigint not null unique,
  verdict text not null default 'pending' check (verdict in ('pending','agree','disagree','unverifiable')),
  detail jsonb not null default '{}',
  review_queue_id uuid,
  sampled_at timestamptz not null default now(),
  checked_at timestamptz
);
create index if not exists automation_accuracy_samples_reason on public.automation_accuracy_samples(reason, checked_at desc);
create table if not exists public.automation_rule_pauses (
  reason text primary key references public.automation_rules(reason),
  paused_at timestamptz not null default now(),
  precision_bound numeric not null,
  verdicts integer not null
);
alter table public.automation_rules enable row level security;
alter table public.automation_accuracy_samples enable row level security;
alter table public.automation_rule_pauses enable row level security;
revoke all on public.automation_rules, public.automation_accuracy_samples, public.automation_rule_pauses from anon, authenticated;

insert into public.automation_rules(reason, verifier) values
 ('autonomy_city_identity_settlement', 'sql'),
 ('invariant_venue_far_from_city', 'sql'),
 ('venue_cross_country_merge_aligned', 'sql'),
 ('autonomy_event_placeholder_removed', 'sql'),
 ('autonomy_venue_category_accepted', 'person'),
 ('autonomy_city_placeholder_promoted', 'person'),
 ('venue_cross_country_merge_detached', 'person'),
 ('autonomy_staging_approved', 'person'),
 ('autonomy_news_teaser_committed', 'person')
on conflict (reason) do update set verifier = excluded.verifier;

-- Generic pause: a paused rule cannot log a repair, so its write rolls back.
create or replace function api_private.refuse_paused_rule() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if exists (select 1 from public.automation_rule_pauses p where p.reason = new.reason) then
    raise exception 'automation rule % is paused for low accuracy; re-enable by deleting its automation_rule_pauses row', new.reason
      using errcode = 'P0001';
  end if;
  return new;
end $fn$;
drop trigger if exists admin_review_repairs_refuse_paused on public.admin_review_repairs;
create trigger admin_review_repairs_refuse_paused before insert on public.admin_review_repairs
  for each row execute function api_private.refuse_paused_rule();

-- SQL verifier: 'agree' | 'disagree' | 'unverifiable' for one repair row.
create or replace function api_private.verify_repair(p_repair public.admin_review_repairs)
returns text language plpgsql stable security definer set search_path = '' as $fn$
declare v text;
begin
  case p_repair.reason
  when 'autonomy_city_identity_settlement' then
    select case
      when c.id is null then 'unverifiable'
      when coalesce(c.enrichment_status#>>'{disposition,state}','') = 'not_a_city' then 'disagree'
      when c.field_provenance#>>'{city_place_audit,classes}' ~* '(former|historical|defunct|dissolved|ghost town|abandoned|city district|borough|ward|quarter)' then 'disagree'
      when coalesce((c.field_provenance#>>'{city_place_audit,source_capture,distance_m}')::numeric, 1e9) > 10000 then 'disagree'
      else 'agree' end into v
    from (select 1) x left join public.cities c on c.id = p_repair.entity_id;
  when 'invariant_venue_far_from_city' then
    select case
      when v1.postal_code is null or btrim(v1.postal_code) = '' then 'unverifiable'
      when exists (select 1 from public.venues o where o.city_id = v1.city_id and o.id <> v1.id and o.duplicate_of_id is null
                     and left(btrim(o.postal_code), 2) = left(btrim(v1.postal_code), 2)) then 'agree'
      when not exists (select 1 from public.venues o where o.city_id = v1.city_id and o.id <> v1.id and coalesce(btrim(o.postal_code),'') <> '') then 'unverifiable'
      else 'disagree' end into v
    from (select 1) x left join public.venues v1 on v1.id = p_repair.entity_id;
  when 'venue_cross_country_merge_aligned' then
    select case
      when d.id is null or k.id is null or coalesce(d.address,'') = '' or coalesce(k.address,'') = '' then 'unverifiable'
      when left(public.city_name_key(d.address), 12) = left(public.city_name_key(k.address), 12) then 'agree'
      else 'disagree' end into v
    from (select 1) x left join public.venues d on d.id = p_repair.entity_id
    left join public.venues k on k.id = d.duplicate_of_id;
  when 'autonomy_event_placeholder_removed' then
    select case
      when coalesce(p_repair.previous_value->>'image_url','') = '' then 'unverifiable'
      when (select count(*) from public.events e where e.image_url = p_repair.previous_value->>'image_url') >= 3
        or (select count(*) from public.admin_review_repairs r2 where r2.reason = p_repair.reason
              and r2.previous_value->>'image_url' = p_repair.previous_value->>'image_url') >= 3 then 'agree'
      else 'disagree' end into v;
  else v := 'unverifiable';
  end case;
  return coalesce(v, 'unverifiable');
end $fn$;

create or replace function api_private.run_rule_accuracy() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare r record; v_out jsonb := '{}'; v_take int; v_bound numeric; v_n int; v_agree int;
begin
  -- 1. Sample.
  for r in select ar.reason, ar.verifier from public.automation_rules ar where ar.enabled loop
    select greatest(5, least(40, ceil(count(*) * 0.02)::int)) into v_take
      from public.admin_review_repairs where reason = r.reason and created_at > now() - interval '7 days';
    if r.verifier = 'person' then
      v_take := greatest(0, 3 - (select count(*) from public.automation_accuracy_samples
                                  where reason = r.reason and sampled_at > now() - interval '7 days'));
    end if;
    insert into public.automation_accuracy_samples(reason, repair_id)
    select r.reason, x.id from public.admin_review_repairs x
    where x.reason = r.reason and x.created_at > now() - interval '7 days'
      and not exists (select 1 from public.automation_accuracy_samples s2 where s2.repair_id = x.id)
    order by md5(x.id::text) limit v_take;
  end loop;

  -- 2. SQL verdicts.
  update public.automation_accuracy_samples s set verdict = api_private.verify_repair(x), checked_at = now()
  from public.admin_review_repairs x, public.automation_rules ar
  where s.repair_id = x.id and ar.reason = s.reason and ar.verifier = 'sql' and s.verdict = 'pending';

  -- 3. Person spot-checks: raise a review row once, then read its decision back.
  with picked as (
    select s1.id sid, gen_random_uuid() qid, s1.reason, x.entity_type, x.entity_id, x.previous_value, x.next_value
    from public.automation_accuracy_samples s1
    join public.admin_review_repairs x on x.id = s1.repair_id
    join public.automation_rules ar on ar.reason = s1.reason
    where ar.verifier = 'person' and s1.verdict = 'pending' and s1.review_queue_id is null),
  ins as (
    insert into public.review_queue(id, entity_type, entity_id, review_type, status, details)
    -- The review page hides entity_type 'ingestion_staging', so staging repairs are relabelled.
    select qid, case when entity_type = 'ingestion_staging' then 'staging_record' else entity_type end,
           entity_id, 'AUTOMATION_SPOT_CHECK', 'pending',
           jsonb_build_object('rule', reason, 'previous', previous_value, 'next', next_value,
                              'source_entity_type', entity_type, 'source_entity_id', entity_id,
                              'question', 'Was this machine decision right? Approve = right, Reject = wrong.')
    from picked returning id)
  update public.automation_accuracy_samples a set review_queue_id = p.qid
  from picked p where a.id = p.sid;
  update public.automation_accuracy_samples a set
    verdict = case q.status when 'resolved' then 'agree' when 'rejected' then 'disagree' end,
    checked_at = now()
  from public.review_queue q
  where q.id = a.review_queue_id and a.verdict = 'pending' and q.status in ('resolved','rejected');

  -- 4. Precision and pause.
  for r in select ar.reason from public.automation_rules ar where ar.enabled loop
    select count(*), count(*) filter (where verdict = 'agree') into v_n, v_agree from (
      select verdict from public.automation_accuracy_samples
      where reason = r.reason and verdict in ('agree', 'disagree') order by checked_at desc limit 50) z;
    v_bound := case when v_n = 0 then null else
      ((v_agree::numeric / v_n) + 1.9208 / v_n - 1.96 * sqrt(((v_agree::numeric / v_n) * (1 - v_agree::numeric / v_n) + 0.9604 / v_n) / v_n))
      / (1 + 3.8416 / v_n) end;
    if v_n >= 20 and v_bound < 0.95 then
      insert into public.automation_rule_pauses(reason, precision_bound, verdicts) values (r.reason, v_bound, v_n)
      on conflict (reason) do nothing;
    end if;
    v_out := v_out || jsonb_build_object(r.reason, jsonb_build_object('verdicts', v_n, 'agree', v_agree, 'bound', round(v_bound, 3)));
  end loop;
  return v_out;
end $fn$;
revoke all on function api_private.run_rule_accuracy() from public, anon, authenticated;
revoke all on function api_private.verify_repair(public.admin_review_repairs) from public, anon, authenticated;
grant execute on function api_private.run_rule_accuracy() to service_role;

create or replace function public.rule_accuracy_signals() returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
    'probe_ok', true,
    'rules', (select count(*) from public.automation_rules where enabled),
    'last_check_at', (select max(checked_at) from public.automation_accuracy_samples),
    'paused', coalesce((select jsonb_agg(reason) from public.automation_rule_pauses), '[]'),
    'paused_still_writing', (select count(*) from public.automation_rule_pauses p
       join public.admin_review_repairs x on x.reason = p.reason and x.created_at > p.paused_at),
    'pending_person', (select count(*) from public.automation_accuracy_samples a join public.automation_rules ar using (reason)
       where ar.verifier = 'person' and a.verdict = 'pending'));
$fn$;
revoke all on function public.rule_accuracy_signals() from public, anon, authenticated;
grant execute on function public.rule_accuracy_signals() to service_role;

insert into public.admin_automations(slug, name, managed_by, enabled, trigger, action, schedule)
values ('rule_accuracy', 'Nightly machine-rule accuracy', 'system', true, '{"type":"schedule"}',
        '{"type":"rpc","fn":"run_rule_accuracy","jobname":"rule_accuracy"}', '55 3 * * *')
on conflict (slug) do nothing;
select cron.schedule('rule_accuracy', '55 3 * * *', 'set statement_timeout = ''240s''; select api_private.run_rule_accuracy();');

-- Spot-check rows reach a person under their own reason.
do $patch$
declare s text;
 a text := $a$  when coalesce(p_read_risk, '') = 'safety' then 'safety'$a$;
 b text := $a$  when coalesce(p_item->'meta'->>'review_type', '') = 'AUTOMATION_SPOT_CHECK' then 'spot_check'
  when coalesce(p_read_risk, '') = 'safety' then 'safety'$a$;
begin
 s := pg_get_functiondef('api_private.admin_review_human_reason(text[],jsonb,text,text,boolean)'::regprocedure);
 if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'human reason anchor changed'; end if;
 execute replace(s, a, b);
end $patch$;

do $verify$ begin
  if (select count(*) from public.automation_rules) < 9 then raise exception 'rule registry incomplete'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'admin_review_repairs_refuse_paused') then
    raise exception 'pause trigger missing'; end if;
  if has_function_privilege('authenticated', 'public.rule_accuracy_signals()', 'EXECUTE') then
    raise exception 'rule accuracy signals are client-callable'; end if;
  if api_private.admin_review_human_reason(array['geography'],
       '{"meta":{"review_type":"AUTOMATION_SPOT_CHECK"}}', null, 'blocked', false) is distinct from 'spot_check' then
    raise exception 'spot checks do not reach a person'; end if;
end $verify$;
