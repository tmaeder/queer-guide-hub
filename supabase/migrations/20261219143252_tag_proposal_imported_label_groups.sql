-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261219143252 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
set local lock_timeout = '5s';

create or replace function api_private.tag_proposal_group(s public.tag_suggestions)
returns text language sql stable set search_path = '' as $fn$
  select case
    when s.source is distinct from 'entity-tag-rules-v1' or s.status <> 'pending'
      or s.metadata->>'origin' is distinct from 'imported-tag' then null
    when s.tag_id is null then 'unmapped'
    when t.is_sensitive or t.is_adult then null
    when s.entity_type = 'event' and t.slug = 'news-sports' then 'wrong_facet'
    when s.entity_type = 'event' and (
           (t.slug in ('tour','cruise','community','party','workshop','social','meetup') and e.event_type::text = t.slug)
        or (t.slug = 'news-pride' and e.event_type::text = 'pride')) then 'type_redundant'
    when s.entity_type = 'venue' and (
           (v.category::text = 'bar'        and t.slug in ('bar','gay-bar','lgbtq-bar','beverage'))
        or (v.category::text = 'club'       and t.slug in ('nightclub','gay-club'))
        or (v.category::text = 'cafe'       and t.slug in ('cafe','coffee'))
        or (v.category::text = 'sauna'      and t.slug = 'sauna')
        or (v.category::text = 'shop'       and t.slug in ('shop','retail'))
        or (v.category::text = 'restaurant' and t.slug = 'restaurant')) then 'type_redundant'
    when s.entity_type in ('venue','organization') and t.slug = 'queer-friendly' then 'queer_friendly'
    when t.slug in ('lgbtq','queer','lgbtq-friendly','inclusive','inclusive-space','queer-community',
                    'community','events','entertainment','nightlife','lgbtq-nightlife') then 'generic_label'
    when t.slug in ('lgbtq-owned','queer-owned') then 'ownership_claim'
    when t.category = 'Destinations' then 'location_label'
  end
  from (select 1) one
  left join public.unified_tags t on t.id = s.tag_id
  left join public.events e on s.entity_type = 'event' and e.id = s.entity_id
  left join public.venues v on s.entity_type = 'venue' and v.id = s.entity_id
$fn$;

revoke all on function api_private.tag_proposal_group(public.tag_suggestions) from public, anon, authenticated, service_role;

do $patch$
declare
  v_src text := pg_get_functiondef('api_private.retire_tag_proposal_groups(integer,boolean)'::regprocedure);
  v_from text := $a$      when 'queer_friendly' then 'auto-resolution: unverified queer-friendly label on a queer venue or organisation; existing tags preserved'$a$;
  v_to text;
begin
  if position('generic_label' in v_src) > 0 then return; end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'retire_tag_proposal_groups: reason anchor not found exactly once';
  end if;
  v_to := v_from || E'\n' ||
    $b$      when 'generic_label'   then 'auto-resolution: imported label restates the platform premise (lgbtq, queer, inclusive...); existing tags preserved'
      when 'ownership_claim' then 'auto-resolution: imported ownership label is not evidence of ownership; existing tags preserved'
      when 'location_label'  then 'auto-resolution: place-name label; the record''s place comes from its city link; existing tags preserved'$b$;
  execute replace(v_src, v_from, v_to);
end $patch$;

do $patch$
declare
  v_src text := pg_get_functiondef('api_private.tag_review_automation_context(uuid,boolean)'::regprocedure);
  v_from text := 'and exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)';
  v_to text := 'and (exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)'
    || E'\n   or (s.metadata->>''origin''=''imported-tag'' and api_private.tag_proposal_group(s) is null))';
begin
  if position('api_private.tag_proposal_group(s) is null' in v_src) > 0 then return; end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'tag_review_automation_context: eligibility anchor not found exactly once';
  end if;
  execute replace(v_src, v_from, v_to);
end $patch$;

do $verify$
declare v_src text;
begin
  if exists (select 1 from public.tag_suggestions ts join public.unified_tags t on t.id = ts.tag_id
             where api_private.tag_proposal_group(ts) is not null and (t.is_sensitive or t.is_adult)) then
    raise exception 'P1: a sensitive or adult tag proposal is classified for retirement';
  end if;
  v_src := pg_get_functiondef('api_private.retire_tag_proposal_groups(integer,boolean)'::regprocedure);
  if position('''generic_label''' in v_src) = 0 or position('''ownership_claim''' in v_src) = 0
     or position('''location_label''' in v_src) = 0 then
    raise exception 'P2: retirement job lacks a reason for a new group';
  end if;
  v_src := pg_get_functiondef('api_private.tag_review_automation_context(uuid,boolean)'::regprocedure);
  if position('exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)' in v_src) = 0
     or position('api_private.tag_proposal_group(s) is null' in v_src) = 0 then
    raise exception 'P3: automation context eligibility not patched';
  end if;
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'review_tag_proposal_groups' and a.enabled and j.active) then
    raise exception 'P4: retirement job is not scheduled';
  end if;
end $verify$;;
