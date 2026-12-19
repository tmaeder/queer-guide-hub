-- Tag proposals from imported labels: retire what needs no evidence, let the
-- review automation judge the rest.
--
-- 221 pending entity-tag-rules-v1 proposals had origin 'imported-tag' (a label
-- the source attached to the record at import, e.g. 'gay-bar' on a Berlin bar)
-- and a canonical tag with NO entity_tag_rules row. The review automation's
-- context, api_private.tag_review_automation_context, only offers an
-- approve candidate when the tag has a rule, so Jev could never settle them
-- and every one waited for a person. Measured 2026-12-19: 0 of the active tag
-- cases had ever reached a Jev decision.
--
-- Two changes, both narrow.
--
-- 1. api_private.tag_proposal_group gains four groups the existing 15-minute
--    job (retire_tag_proposal_groups, 20261218155002) retires as superseded.
--    All rows were read by tag:
--      type_redundant  the label restates what the record already is: bar /
--                      gay-bar / lgbtq-bar / beverage on a bar, nightclub /
--                      gay-club on a club, cafe / coffee on a cafe, sauna on
--                      a sauna, shop / retail on a shop, restaurant on a
--                      restaurant; social / meetup on an event of that type.
--      generic_label   lgbtq, queer, lgbtq-friendly, inclusive, inclusive-space,
--                      queer-community, community, events, entertainment,
--                      nightlife, lgbtq-nightlife: they restate the platform's
--                      premise, as the queer_friendly group already did.
--      ownership_claim lgbtq-owned, queer-owned: the automation is told never
--                      to make ownership claims, and an import label is not
--                      evidence of one.
--      location_label  a Destinations tag (e.g. 'manhattan') on a record: the
--                      record's place comes from its city link, not a tag.
--    Sensitive and adult tags are still never classified (P1 below).
--
-- 2. tag_review_automation_context counts an imported label as eligible when
--    its tag has no rule but no group claims it. Jev then decides against the
--    publisher page it fetches, under the same instruction as every other
--    candidate ("only when publisher evidence establishes this exact activity
--    ... incidental mentions, negation and another entity are insufficient"),
--    and abstains to a person when unsure. Everything else about the context
--    (public-record gates, manual holds, prior rejections) is unchanged.
--
-- Nothing here adds or removes a tag on any record; approvals go through the
-- existing apply_source_reviewed_tag writer and its checks.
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

-- Reasons for the new groups in the retirement job. Patched in place: the
-- function body is owned by 20261218155002 and is not restated here.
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

-- Imported labels without a rule become eligible for the review automation.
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
  -- P1 a sensitive or adult tag proposal is never classified for retirement.
  if exists (select 1 from public.tag_suggestions ts join public.unified_tags t on t.id = ts.tag_id
             where api_private.tag_proposal_group(ts) is not null and (t.is_sensitive or t.is_adult)) then
    raise exception 'P1: a sensitive or adult tag proposal is classified for retirement';
  end if;

  -- P2 the retirement job knows a reason for every new group.
  v_src := pg_get_functiondef('api_private.retire_tag_proposal_groups(integer,boolean)'::regprocedure);
  if position('''generic_label''' in v_src) = 0 or position('''ownership_claim''' in v_src) = 0
     or position('''location_label''' in v_src) = 0 then
    raise exception 'P2: retirement job lacks a reason for a new group';
  end if;

  -- P3 the context keeps the rule arm and adds the imported-label arm.
  v_src := pg_get_functiondef('api_private.tag_review_automation_context(uuid,boolean)'::regprocedure);
  if position('exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)' in v_src) = 0
     or position('api_private.tag_proposal_group(s) is null' in v_src) = 0 then
    raise exception 'P3: automation context eligibility not patched';
  end if;

  -- P4 the retirement job is still scheduled.
  if not exists (select 1 from cron.job j join public.admin_automations a on a.action->>'jobname' = j.jobname
                 where a.slug = 'review_tag_proposal_groups' and a.enabled and j.active) then
    raise exception 'P4: retirement job is not scheduled';
  end if;
end $verify$;
