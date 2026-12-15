-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- Consolidate the duplicate introduced by the vocabulary publication.
-- Keep the established identity, reviewed summary, taxonomy and source hold.
set local lock_timeout='3s';
set local statement_timeout='60s';
select set_config('app.actor','migration:publication_duplicate_concept',true);
-- Cached snapshots can contain explicit IDs while their sequence still starts at 1.
do $sequence$
declare sequence_name regclass; last_id bigint; highest_id bigint; sequence_called boolean;
begin
 select pg_get_serial_sequence('public.tag_slug_redirects','id')::regclass into sequence_name;
 if sequence_name is not null then
  lock table public.tag_slug_redirects in share row exclusive mode;
  execute format('select last_value,is_called from %s',sequence_name) into last_id,sequence_called;
  select max(id) into highest_id from public.tag_slug_redirects;
  if highest_id is not null and (highest_id>last_id or (highest_id=last_id and not sequence_called)) then
   perform setval(sequence_name,highest_id,true);
  end if;
 end if;
end $sequence$;
do $repair$
declare canonical public.unified_tags; duplicate public.unified_tags;
 canonical_before jsonb; duplicate_categories jsonb; merge_audit uuid;
begin
 perform 1 from public.unified_tags
  where slug in ('sensation-stimulation-devices','sensation-and-stimulation-devices')
  order by id for update;
 select * into canonical from public.unified_tags where slug='sensation-stimulation-devices';
 select * into duplicate from public.unified_tags where slug='sensation-and-stimulation-devices';
 if canonical.id is null or duplicate.id is null then return; end if;
 if duplicate.status='merged' and duplicate.merged_into_id=canonical.id then return; end if;
 if canonical.status<>'active' or canonical.merged_into_id is not null
  or duplicate.status<>'active' or duplicate.merged_into_id is not null
  or canonical.entity_kind::text<>'concept' or duplicate.entity_kind::text<>'concept'
  or lower(btrim(canonical.name))<>lower(btrim(duplicate.name))
  or coalesce(duplicate.human_reviewed,false)
  or not (coalesce(duplicate.enrichment_status,'{}'::jsonb)?'kinktionary_20261215')
  or nullif(btrim(canonical.long_description),'') is not null
  or nullif(btrim(duplicate.long_description),'') is null
  or duplicate.knowledge_published_at is null then
  raise exception 'Publication duplicate changed; review required';
 end if;
 canonical_before:=to_jsonb(canonical);
 select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) into duplicate_categories
  from public.tag_category_assignments a where a.tag_id=duplicate.id;

 update public.unified_tags set
  long_description=duplicate.long_description,
  knowledge_published_at=duplicate.knowledge_published_at,
  human_reviewed=false,prose_reviewed_at=duplicate.prose_reviewed_at,
  enrichment_status=coalesce(canonical.enrichment_status,'{}'::jsonb)||
   jsonb_build_object('kinktionary_20261215',duplicate.enrichment_status->'kinktionary_20261215'),
  updated_at=now()
 where id=canonical.id;
 insert into public.tag_sources(tag_id,source_type,source_url,claim_summary,is_public)
 select canonical.id,s.source_type,s.source_url,s.claim_summary,s.is_public
 from public.tag_sources s where s.tag_id=duplicate.id and not exists(
  select 1 from public.tag_sources c where c.tag_id=canonical.id
   and c.source_type=s.source_type and c.source_url is not distinct from s.source_url
   and c.claim_summary is not distinct from s.claim_summary)
 on conflict do nothing;
 -- Preserve the canonical primary category while retaining the extra membership.
 update public.tag_category_assignments set is_primary=false
  where tag_id=duplicate.id and is_primary;
 merge_audit:=public.merge_tag_concept(canonical.id,duplicate.id,
  'migration:publication_duplicate_concept','publication duplicate: same name and concept');
 update public.tag_merge_audit set snapshot=snapshot||jsonb_build_object(
  '__canonical_before_enrichment',canonical_before,
  '__duplicate_before_merge',to_jsonb(duplicate),
  '__duplicate_categories_before_primary_demotion',duplicate_categories)
 where id=merge_audit;
 if not exists(select 1 from public.tag_slug_redirects
  where old_slug=duplicate.slug and new_slug=canonical.slug and tag_id=canonical.id) then
  raise exception 'Canonical redirect missing';
 end if;
 -- The redirect preserves the alternate URL; the identical display-name alias is redundant.
 delete from public.tag_aliases where canonical_tag_id=canonical.id
  and alias_slug=duplicate.slug and lower(btrim(alias_name))=lower(btrim(canonical.name));
 if not exists(select 1 from public.unified_tags c where c.id=canonical.id
  and c.status='active' and c.description is not distinct from canonical.description
  and c.category_id is not distinct from canonical.category_id
  and c.source_required is not distinct from canonical.source_required
  and c.source_review_status is not distinct from canonical.source_review_status
  and c.is_adult is not distinct from canonical.is_adult
  and c.is_sensitive is not distinct from canonical.is_sensitive
  and c.restoration_review_required is not distinct from canonical.restoration_review_required
  and c.publication_role is not distinct from canonical.publication_role
  and c.seo_indexable is not distinct from canonical.seo_indexable
  and c.long_description=duplicate.long_description and not c.human_reviewed
  and c.knowledge_published_at is not null) then
  raise exception 'Canonical publication or protected fields changed';
 end if;
 if exists(select 1 from public.unified_tags where status='active' and merged_into_id is null
  group by lower(btrim(name)),entity_kind having count(*)>1) then
  raise exception 'Duplicate active concept name remains';
 end if;
end $repair$;
