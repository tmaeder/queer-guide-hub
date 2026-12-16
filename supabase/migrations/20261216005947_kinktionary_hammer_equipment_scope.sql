-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- Further independent-source research explicitly authorised for direct live publication.
-- All reviews are automated; human/specialist review is not asserted.
set local statement_timeout='600s';
select set_config('app.actor','editorial:kinktionary-research-286-20261216',true);
create temp table _kink_research on commit drop as
select * from jsonb_to_recordset($research$[{"slug":"hammer","name":"Hammer","description":"A hand-held striking tool with a weighted head and handle, listed here as impact equipment.","body":"<p>Hammer names a striking tool with a weighted head attached to a handle. General tool references describe its structure and the way the head concentrates force. In the Kinktionary vocabulary listing, the word appears specifically under impact tools.</p><h2>Object meaning and scope</h2><p>The category identifies the intended object sense, rather than a person, a role or an unrelated metaphor. Together, the category and the ordinary tool definition clarify the basic meaning.</p><p>They do not establish a particular material, size or specialized design for kink use. The equipment name should not be expanded into an operating technique or treated as evidence that an ordinary construction tool is suitable for a particular bodily application.</p>","before_hash":"6b642eba95086a39ba49b1f786600287","after_hash":"284d4d547459af88d388f26f6f3acb1a","uncertain":false,"metadata":{"resolution":"clarified","meaning_uncertain":false,"uncertainty_reason":null,"definition":"A hand-held striking tool with a weighted head and handle, listed here as impact equipment.","factual_points":["A hand-held striking tool with a weighted head and handle, listed here as impact equipment."],"sources":[{"url":"https://lexkite.com/en/words/hammer","claim":"Reference for the scoped explanation in the revised entry.","publisher":"lexkite.com","quality":"reference_or_primary_candidate","access":"retrieved_page","sha256":"2b9ec989d7c6e7867427da34f02561b983bf350e59733dd47e0c029946833ab3","accessed_at":"2026-12-15T23:24:45.421Z","evidence_ids":["84e154c033-0"]},{"url":"https://en.wikipedia.org/wiki/Hammer","claim":"Reference for the scoped explanation in the revised entry.","publisher":"en.wikipedia.org","quality":"reference_or_primary_candidate","access":"retrieved_page","sha256":"052532a92a65772ec075fc546773ff181854abc29a0c12f0e23024e79ac35046","accessed_at":"2026-12-15T23:24:45.423Z","evidence_ids":["c7a0f8ec30-1"]}],"review":{"passed":true,"issues":[],"author_model":"@cf/openai/gpt-oss-120b","review_model":"@cf/openai/gpt-oss-120b","at":"2026-12-16T00:27:08.676Z","automated":true,"human_reviewed":false,"root_scope_review":{"at":"2026-12-16T00:58:22.989Z","automated":true,"human_reviewed":false,"changes":["Resolved the object meaning using the verified impact-tool category and dictionary definition, without inferring an operating technique."]}},"final_evidence_check":{"slug":"hammer","passed":true,"issues":[],"corrected_description":null,"corrected_long_description":null,"copy_hash":"5e248430ea7bca3d3ae79e719dd19db9b1502a7628405fcca23f6b99e1cdd513","at":"2026-12-16T00:58:26.203Z","model":"@cf/openai/gpt-oss-120b","automated":true,"human_reviewed":false},"publication_authorization":"User explicitly requested additional-source research of all 286 and direct live updates, 2026-12-16","licence":"Original prose; no FetLife definitions copied or adapted.","checked_at":"2026-12-16T00:27:08.676Z"},"sources":[{"url":"https://lexkite.com/en/words/hammer","claim":"Reference for the scoped explanation in the revised entry.","publisher":"lexkite.com","quality":"reference_or_primary_candidate","access":"retrieved_page","sha256":"2b9ec989d7c6e7867427da34f02561b983bf350e59733dd47e0c029946833ab3","accessed_at":"2026-12-15T23:24:45.421Z","evidence_ids":["84e154c033-0"]},{"url":"https://en.wikipedia.org/wiki/Hammer","claim":"Reference for the scoped explanation in the revised entry.","publisher":"en.wikipedia.org","quality":"reference_or_primary_candidate","access":"retrieved_page","sha256":"052532a92a65772ec075fc546773ff181854abc29a0c12f0e23024e79ac35046","accessed_at":"2026-12-15T23:24:45.423Z","evidence_ids":["c7a0f8ec30-1"]}]}]$research$::jsonb)
as x(slug text,name text,description text,body text,before_hash text,after_hash text,
 uncertain boolean,metadata jsonb,sources jsonb);

do $guard$ begin
 if exists(select 1 from _kink_research n left join public.unified_tags t on t.slug=n.slug
  where t.id is null or t.status<>'active' or t.knowledge_published_at is null
   or public.normalize_tag_slug(t.name) is distinct from public.normalize_tag_slug(n.name)
   or md5(coalesce(t.description,'')||E'\n'||coalesce(t.long_description,'')) not in(n.before_hash,n.after_hash))
 then raise exception 'Research target identity, publication or copy changed since capture';end if;
end $guard$;

do $publish$
declare n record; v_entry uuid; v_proposal uuid; v_base jsonb; v_proposed jsonb;
begin
for n in select * from _kink_research loop
 v_entry:=null;v_proposal:=null;
 select e.id,jsonb_build_object('description',t.description,'long_description',t.long_description)
 into v_entry,v_base from public.knowledge_editorial_entries e
 join public.unified_tags t on t.id=e.entity_id
 where e.entity_type='unified_tags' and t.slug=n.slug;
 v_proposed:=jsonb_build_object('description',n.description,'long_description',n.body);
 if v_entry is not null and v_base is distinct from v_proposed then
  update public.knowledge_editorial_proposals set status='superseded',updated_at=now(),
   review_note='Superseded by explicit user-authorised independent-source research, 2026-12-16.'
   where entry_id=v_entry and status in('research','draft','review','approved');
  insert into public.knowledge_editorial_proposals(entry_id,base_hash,base_snapshot,patch,status,
   checks,sources,reviewed_at,review_note,provenance)
  values(v_entry,api_private.knowledge_hash(v_base),v_base,v_proposed,'approved',n.metadata,n.sources,
   now(),'Direct publication explicitly requested. Evidence and prose reviews automated; no human or expert attestation.',
   jsonb_build_object('actor','editorial:kinktionary-research-286-20261216','authorization','Explicit user instruction to research all 286 and update live'))
  returning id into v_proposal;
  perform set_config('app.knowledge_proposal',v_proposal::text,true);
 end if;
 update public.unified_tags t set
  description=n.description,short_description=n.description,long_description=n.body,
  description_i18n=case when t.description is distinct from n.description then '{}'::jsonb else t.description_i18n end,
  human_reviewed=false,prose_reviewed_at=now(),last_verified_at=now(),
  wikipedia_url=case when t.wikipedia_url=n.metadata->'unrelated_ontology'->>'wikipedia_url' then null else t.wikipedia_url end,
  wikidata_id=case when t.wikidata_id=n.metadata->'unrelated_ontology'->>'wikidata_id' then null else t.wikidata_id end,
  source_review_status=case when n.uncertain then 'required_missing' else 'complete' end,
  source_review_note='Additional independent-source research and two-model prose checks, 2026-12-16. Working glossary usages remain attributed and uncertain; no human or specialist review asserted.',
  enrichment_status=coalesce(t.enrichment_status,'{}'::jsonb)||
   jsonb_build_object('kinktionary_20261215',coalesce(t.enrichment_status->'kinktionary_20261215','{}'::jsonb)||
    jsonb_build_object('meaning_uncertain',n.uncertain,'uncertainty_reason',n.metadata->'uncertainty_reason',
     'semantic_review',n.metadata->'review','additional_research','kinktionary_research_20261216'),
    'kinktionary_research_20261216',n.metadata),updated_at=now()
 where t.slug=n.slug;
 if v_proposal is not null then
  update public.knowledge_editorial_proposals set status='published',published_at=now(),
   publication_mode='direct_user_authorization',publication_snapshot=v_proposed,updated_at=now()
   where id=v_proposal;
 end if;
 perform set_config('app.knowledge_proposal','',true);
end loop;
end $publish$;

-- Plain editorial links are exposed by get_tag_reference_links. is_public is
-- reserved for instrument/clinical citation cards and must stay false here.
insert into public.tag_sources(tag_id,source_type,source_url,claim_summary,official_title,is_public,verified_at)
select distinct on(t.id,source->>'url') t.id,'editorial:kinktionary-independent-research-20261216',source->>'url',source->>'claim',source->>'publisher',false,now()
from _kink_research n join public.unified_tags t on t.slug=n.slug
cross join lateral jsonb_array_elements(n.sources) source
where not exists(select 1 from public.tag_sources s where s.tag_id=t.id
 and s.source_type='editorial:kinktionary-independent-research-20261216' and s.source_url=source->>'url');

update public.tag_sources s set is_public=false,verified_at=now()
from _kink_research n join public.unified_tags t on t.slug=n.slug
cross join lateral jsonb_array_elements(n.sources) source
where s.tag_id=t.id and s.source_type='editorial:kinktionary-independent-research-20261216' and s.source_url=source->>'url';

do $assert$ begin
 if exists(select 1 from _kink_research n join public.unified_tags t on t.slug=n.slug
  where md5(coalesce(t.description,'')||E'\n'||coalesce(t.long_description,''))<>n.after_hash
   or t.status<>'active' or t.knowledge_published_at is null or t.human_reviewed
   or (t.enrichment_status->'kinktionary_20261215'->>'meaning_uncertain')::boolean is distinct from n.uncertain
   or (n.uncertain and t.source_review_status<>'required_missing')
   or (not n.uncertain and t.source_review_status<>'complete'))
 then raise exception 'Research publication verification failed';end if;
end $assert$;
