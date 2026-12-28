-- The Swiss registry (aids.ch) says how a centre can be reached for counselling. The
-- import read `anonymous` as "anonymous testing" and `without_appointment` as "walk-in",
-- and the commit only ever added tags. source-aids-ch now sends counselling and tests
-- apart (`access_tags`, each with the page and sentence behind it) together with the
-- list of tags it decides (`managed_access_tags`). This file makes the commit follow
-- that list in both directions and removes what the old reading left behind.

set local lock_timeout = '5s';

insert into public.unified_tags(slug, name, description, short_description, category, entity_kind,
  publication_role, publication_role_reviewed_at, publication_role_review_note, seo_indexable, seo_deindex_reason,
  source_required, source_review_status, source_reviewed_at, source_review_note, ontology_review_status, ontology_reviewed_at,
  human_reviewed, verification_status, enrichment_status)
select d.slug, d.name, d.description, d.description, t.category, 'descriptor',
  'utility', now(), 'Directory access label, not a glossary article.', false, 'Directory utility filter, not a glossary article.',
  false, 'general_reference', now(), 'Source: aids.ch service channels and the centres'' own websites; evidence on each assignment.',
  'reviewed', now(), false, 'auto',
  jsonb_build_object('directory_facet', 'feature', 'directory_review',
    jsonb_build_object('date', '2026-12-28', 'source_url', 'https://aids.ch/en/addresses/', 'require_assignment_review', true))
from (values
  ('anonymous-counselling', 'Anonymous counselling', 'Provider offers counselling without giving a name. This says nothing about tests.'),
  ('walk-in-counselling', 'Walk-in counselling', 'Provider offers counselling without an appointment. This says nothing about tests.'),
  ('testing-by-appointment', 'Tests by appointment', 'Provider asks for an appointment before a test. Check the booking details before visiting.')
) d(slug, name, description)
join public.unified_tags t on t.slug = 'walk-in'
where not exists (select 1 from public.unified_tags x where x.slug = d.slug);

create or replace function api_private.sync_service_access_tags(p_org uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_managed uuid[];
  v_kept uuid[];
  v_slugs text[];
begin
  -- Sources that do not send the list keep the old add-only behaviour.
  if jsonb_typeof(p->'managed_access_tags') is distinct from 'array' then return; end if;

  select coalesce(array_agg(t.id), '{}') into v_managed
    from public.unified_tags t
   where t.slug in (select jsonb_array_elements_text(p->'managed_access_tags'))
     and t.status = 'active' and t.merged_into_id is null;

  -- A tag an editor added by hand stays. Approving a proposal that only repeated the
  -- registry's label is not such a tag: its evidence is the label that was misread.
  select coalesce(array_agg(a.tag_id), '{}') into v_kept
    from public.unified_tag_assignments a
   where a.entity_id = p_org and a.entity_type in ('organization', 'organizations')
     and a.tag_id = any(v_managed)
     and a.assignment_source = 'manual' and a.reviewed_at is not null
     and coalesce(a.evidence->>'origin', '') not in ('imported-tag', 'delegated-source-review');

  delete from public.unified_tag_assignments a
   where a.entity_id = p_org and a.entity_type in ('organization', 'organizations')
     and a.tag_id = any(v_managed) and not a.tag_id = any(v_kept);

  insert into public.unified_tag_assignments(tag_id, entity_id, entity_type, assignment_source, assignment_context, evidence, reviewed_at)
  select t.id, p_org, 'organization', 'service-access', 'access-policy', x.e - 'slug', now()
    from jsonb_array_elements(coalesce(p->'access_tags', '[]')) x(e)
    join public.unified_tags t on t.slug = x.e->>'slug' and t.id = any(v_managed)
  on conflict (tag_id, entity_id, entity_type) do nothing;

  select coalesce(array_agg(t.slug), '{}') into v_slugs
    from public.unified_tag_assignments a
    join public.unified_tags t on t.id = a.tag_id
   where a.entity_id = p_org and a.entity_type in ('organization', 'organizations')
     and a.tag_id = any(v_managed);

  update public.organizations o
     set tags = array(
           select x.s from unnest(o.tags) x(s)
            where x.s not in (select jsonb_array_elements_text(p->'managed_access_tags'))
           union
           select unnest(v_slugs))
   where o.id = p_org
     and array(select x.s from unnest(o.tags) x(s)
                where x.s in (select jsonb_array_elements_text(p->'managed_access_tags')) order by 1)
         is distinct from array(select x.s from unnest(v_slugs) x(s) order by 1);
end $fn$;

revoke all on function api_private.sync_service_access_tags(uuid, jsonb) from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('public.commit_health_service_org(jsonb)'::regprocedure);
  v_from constant text := E'  return v_id;\nend ';
  v_to constant text := E'  perform api_private.sync_service_access_tags(v_id, p);\n\n  return v_id;\nend ';
begin
  if position('sync_service_access_tags' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'commit_health_service_org: expected one place to add the access tags';
  end if;
  execute replace(v_def, v_from, v_to);
end $patch$;

-- Remove the old reading now. The next import adds what a website or a counselling
-- channel supports; until then these centres say less, not something wrong.
do $clean$
declare
  r record;
begin
  for r in
    select o.id from public.organizations o
     where o.duplicate_of_id is null
       and o.field_provenance->'source'->>'name' = 'aids-ch'
       and o.tags && array['anonymous-testing', 'walk-in']
  loop
    perform api_private.sync_service_access_tags(r.id,
      '{"managed_access_tags": ["anonymous-testing", "walk-in"], "access_tags": []}');
  end loop;
end $clean$;

do $verify$
declare
  n integer;
begin
  select count(*) into n from public.unified_tags
   where slug in ('anonymous-counselling', 'walk-in-counselling', 'testing-by-appointment')
     and status = 'active' and merged_into_id is null;
  if n <> 3 then raise exception 'access tags missing: % of 3', n; end if;

  select count(*) into n
    from public.organizations o
   where o.duplicate_of_id is null
     and o.field_provenance->'source'->>'name' = 'aids-ch'
     and o.tags && array['anonymous-testing', 'walk-in']
     and not exists (
       select 1 from public.unified_tag_assignments a join public.unified_tags t on t.id = a.tag_id
        where a.entity_id = o.id and t.slug in ('anonymous-testing', 'walk-in') and a.reviewed_at is not null);
  if n > 0 then raise exception '% aids.ch centres still carry a test claim from the registry', n; end if;
end $verify$;
