#!/usr/bin/env node
// Compile reviewed, original prose into bounded, transactional publication batches.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ALIASES, NEW_DEFINITIONS, RICH_BODIES } from './kinktionary-reconciliation-definitions.mjs';
import { slugify } from './match-kinktionary-to-tags.mjs';

const value = (flag) => process.argv[process.argv.indexOf(flag) + 1];
const input = value('--input');
const reviewed = value('--reviewed');
const output = value('--output');
if (!process.argv.includes('--input') || !process.argv.includes('--reviewed') || !process.argv.includes('--output')) {
  throw new Error('--input, --reviewed and --output are required');
}
const entries = JSON.parse(await readFile(input, 'utf8'));
const quote = (text) => text == null ? 'null' : `'${String(text).replaceAll("'", "''")}'`;
const category = {
  consent: 'consent-negotiation', genders: 'gender-identity',
  'sexual-orientations': 'sexual-orientation', 'romantic-orientations': 'sexual-orientation',
  relationships: 'relationship-structures', roles: 'bdsm-power-exchange',
  'gay-culture': 'subcultures', 'kink-activities': 'practices-play',
  'sexual-activities': 'practices-play', 'philia-fetish': 'fetishes-interests',
  'sex-slang': 'slang-terminology', 'pop-culture': 'media-film-music',
  'toys-equipment': 'gear-aesthetics', pornography: 'media-film-music',
  'play-spaces': 'kink-community', events: 'kink-community', holidays: 'kink-community',
  'sexual-health': 'sexual-health', 'mental-health': 'mental-health',
  'scene-safety': 'consent-negotiation', 'safety-resources': 'physical-digital-safety',
  glossary: 'slang-terminology', disability: 'health', abbreviations: 'slang-terminology',
};
const adultSections = new Set(['roles', 'kink-activities', 'sexual-activities', 'philia-fetish', 'sex-slang', 'toys-equipment', 'pornography', 'play-spaces']);
const sources = new Map(NEW_DEFINITIONS.map(([name, , , , url]) => [slugify(name), url]));
const records = [];
for (const entry of entries) {
  const copy = JSON.parse(await readFile(join(reviewed, `${entry.slug}.json`), 'utf8'));
  if (copy.slug !== entry.slug || copy.review?.passed !== true) throw new Error(`Unreviewed entry: ${entry.slug}`);
  if (copy.final_edit?.passed !== true) throw new Error(`Missing independent final edit: ${entry.slug}`);
  if (typeof copy.meaning_uncertain !== 'boolean') throw new Error(`Missing uncertainty: ${entry.slug}`);
  if (entry.definition_status === 'unknown' && !copy.meaning_uncertain && !RICH_BODIES[entry.slug]) {
    throw new Error(`Uncorroborated meaning presented as fact: ${entry.slug}`);
  }
  const body = RICH_BODIES[entry.slug] || copy.long_description;
  if (!copy.description || !body || /<(?:script|iframe|style|form|img|svg|a)\b|\bon\w+\s*=|javascript:|data:/i.test(body)) throw new Error(`Invalid prose: ${entry.slug}`);
  if (/supplied (?:definition|facts)|source material|verification status|editorial process/i.test(body)) throw new Error(`Editorial machinery in prose: ${entry.slug}`);
  records.push({
    slug: entry.slug, name: entry.name, expected_id: entry.existing_id,
    description: copy.description, body,
    category_id: entry.existing_category_id,
    category_slug: entry.category_slug || category[entry.sections[0]],
    adult: adultSections.has(entry.sections[0]),
    uncertain: copy.meaning_uncertain,
    source_url: entry.independent_source_url || sources.get(entry.slug) || null,
    previous_status: entry.existing_status,
    previously_inferred: entry.meaning_previously_inferred,
    wrong_sense_repaired: Boolean(entry.wrong_sense_repaired),
    metadata: {
      source_pages: entry.source_pages.map((href) => 'https://fetlife.com' + href),
      meaning_uncertain: copy.meaning_uncertain,
      uncertainty_reason: copy.uncertainty_reason || null,
      semantic_review: copy.review,
      final_edit: copy.final_edit,
      authoring: copy.authoring,
      publication_authorization: 'User explicitly requested all entries live, no drafts, 2026-12-15',
      licence: 'Vocabulary-only comparison. Original editorial prose; no Kinktionary definitions used.',
    },
  });
}
if (new Set(records.map((entry) => entry.slug)).size !== records.length) throw new Error('Duplicate publication slug');
await mkdir(output, { recursive: true });
await writeFile(join(output, 'publication.json'), JSON.stringify(records, null, 2) + '\n');

const header = `-- Complete Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- User explicitly requested immediate publication, no drafts, and substantial
-- explanations on every entry. Semantic checks are automated, not human review.
-- Existing RLS, age gates and source requirements remain in force.
set local statement_timeout = '600s';
select set_config('app.actor','editorial:kinktionary-full-publication-20261215',true);
`;
const upsert = (predicate) => `
merge into public.unified_tags t
using (
 select n.*,c.id as resolved_category_id,c.name as resolved_category
 from _kink_copy n join public.tag_categories c on c.id=n.category_id
  or (n.category_id is null and c.slug=n.category_slug)
 where ${predicate}
) n on t.slug=n.slug
when matched then update set
 description=n.description,short_description=n.description,long_description=n.body,
 description_i18n=case when t.description is distinct from n.description then '{}'::jsonb else t.description_i18n end,
 status='active',deprecated_at=null,deprecation_reason=null,merged_into_id=null,
 category_id=n.resolved_category_id,category=n.resolved_category,
 verification_status='reviewed',human_reviewed=false,
 prose_reviewed_at=now(),last_verified_at=now(),restoration_review_required=false,
 knowledge_published_at=now(),localisation_review_status='deferred',
 source_review_status=case when n.uncertain then 'required_missing' when t.source_review_status='complete' then 'complete' when n.source_url is not null then 'complete' else 'general_reference' end,
 source_review_note='Original expanded prose checked automatically; direct publication explicitly authorised by user. No human or specialist review asserted.',
 ontology_review_status=case when t.ontology_review_status='pending' then 'none_applicable' else t.ontology_review_status end,
 enrichment_status=coalesce(t.enrichment_status,'{}'::jsonb)||jsonb_build_object('kinktionary_20261215',n.metadata),
 wikidata_id=case when n.wrong_sense_repaired or (n.previous_status='deprecated' and n.previously_inferred) then null else t.wikidata_id end,
 wikipedia_url=case when n.wrong_sense_repaired or (n.previous_status='deprecated' and n.previously_inferred) then null else t.wikipedia_url end,
 scientific_data=case when n.wrong_sense_repaired then null else t.scientific_data end,
 image_url=case when n.wrong_sense_repaired then null else t.image_url end,
 updated_at=now()
when not matched then insert
 (name,slug,description,short_description,long_description,category_id,category,entity_kind,status,
 is_adult,is_sensitive,verification_status,human_reviewed,publication_role,prose_reviewed_at,last_verified_at,
 seo_indexable,source_review_status,source_review_note,ontology_review_status,localisation_review_status,enrichment_status,knowledge_published_at)
 values(n.name,n.slug,n.description,n.description,n.body,n.resolved_category_id,n.resolved_category,'concept','active',
 n.adult,n.adult,'reviewed',false,'utility',now(),now(),false,
 case when n.uncertain then 'required_missing' when n.source_url is not null then 'complete' else 'general_reference' end,
 'Original expanded prose checked automatically; direct publication explicitly authorised by user. No human or specialist review asserted.',
 'none_applicable','deferred',jsonb_build_object('kinktionary_20261215',n.metadata),now());
`;
const batches = [];
for (let start = 0; start < records.length; start += 180) {
  const batch = records.slice(start, start + 180);
  const payload = JSON.stringify(batch);
  if (payload.includes('$vocabulary$')) throw new Error('Unexpected payload delimiter');
  const sql = header + `
create temp table _kink_copy on commit drop as
select * from jsonb_to_recordset($vocabulary$${payload}$vocabulary$::jsonb)
as x(slug text,name text,expected_id uuid,description text,body text,category_id uuid,
 category_slug text,adult boolean,uncertain boolean,source_url text,
 previous_status text,previously_inferred boolean,wrong_sense_repaired boolean,metadata jsonb);

do $guard$ begin
 if exists(select 1 from _kink_copy n left join public.unified_tags t on t.slug=n.slug
  where t.id is not null and public.normalize_tag_slug(t.name) is distinct from public.normalize_tag_slug(n.name))
 then raise exception 'Canonical identity changed since capture';end if;
 if exists(select 1 from _kink_copy n where n.category_id is null and not exists
  (select 1 from public.tag_categories c where c.slug=n.category_slug))
 then raise exception 'Unresolved category';end if;
end $guard$;

do $publish$
declare v_copy record; v_entry uuid; v_proposal uuid; v_base jsonb; v_proposed jsonb;
begin
for v_copy in select n.* from _kink_copy n join public.unified_tags t on t.slug=n.slug join public.knowledge_editorial_entries e on e.entity_type='unified_tags' and e.entity_id=t.id loop
 v_entry:=null;v_proposal:=null;
 select e.id,jsonb_build_object('description',t.description,'long_description',t.long_description)
 into v_entry,v_base from public.knowledge_editorial_entries e
 join public.unified_tags t on t.id=e.entity_id
 where e.entity_type='unified_tags' and t.slug=v_copy.slug;
 v_proposed:=jsonb_build_object('description',v_copy.description,'long_description',v_copy.body);
 if v_entry is not null and v_base is distinct from v_proposed then
  update public.knowledge_editorial_proposals set status='superseded',updated_at=now(),
   review_note='Superseded by user-authorised full vocabulary publication, 2026-12-15.'
   where entry_id=v_entry and status in ('research','draft','review','approved');
  insert into public.knowledge_editorial_proposals(entry_id,base_hash,base_snapshot,patch,status,
   checks,sources,reviewed_at,review_note,provenance)
  values(v_entry,api_private.knowledge_hash(v_base),v_base,v_proposed,'approved',
   v_copy.metadata,
   case when v_copy.source_url is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('url',v_copy.source_url,'scope','Definition anchor')) end,
   now(),'User explicitly authorised direct publication of all terms, no drafts. Prose checks are automated; no human or specialist review asserted.',
   jsonb_build_object('actor','editorial:kinktionary-full-publication-20261215','authorization','Explicit user instruction, 2026-12-15'))
  returning id into v_proposal;
  perform set_config('app.knowledge_proposal',v_proposal::text,true);
 end if;

${upsert('n.slug=v_copy.slug')}
 if v_proposal is not null then
  update public.knowledge_editorial_proposals set status='published',published_at=now(),
   publication_mode='direct_user_authorization',publication_snapshot=v_proposed,updated_at=now()
  where id=v_proposal;
 end if;
 perform set_config('app.knowledge_proposal','',true);
end loop;
end $publish$;

${upsert("not exists (select 1 from public.unified_tags t join public.knowledge_editorial_entries e on e.entity_type='unified_tags' and e.entity_id=t.id where t.slug=n.slug)")}

-- Re-file only missing primary assignments. Existing reviewed taxonomy is retained.
insert into public.tag_category_assignments(tag_id,category_id,is_primary)
select t.id,t.category_id,true from public.unified_tags t join _kink_copy n on n.slug=t.slug
where not exists(select 1 from public.tag_category_assignments a where a.tag_id=t.id and a.is_primary)
on conflict(tag_id,category_id) do update set is_primary=true;

-- Retain the audit trail, but do not display citations for a repaired wrong subject.
update public.tag_sources s set is_public=false
from _kink_copy n,public.unified_tags t
where n.wrong_sense_repaired and t.slug=n.slug and s.tag_id=t.id
 and s.is_public and s.source_url is distinct from n.source_url;

insert into public.tag_sources(tag_id,source_type,source_url,claim_summary,is_public)
select t.id,'editorial:kinktionary-reconciliation',n.source_url,
 case when n.uncertain then 'Vocabulary confirmed; precise meaning remains uncertain and is explicitly qualified in the published text.'
 else 'Original expanded explanation checked against editorial anchors and an independent semantic critique. This does not assert human review.' end,false
from _kink_copy n join public.unified_tags t on t.slug=n.slug
where not exists(select 1 from public.tag_sources s where s.tag_id=t.id and s.source_type='editorial:kinktionary-reconciliation');

do $assert$ begin
 if exists(select 1 from _kink_copy n left join public.unified_tags t on t.slug=n.slug
  where t.id is null or t.status<>'active' or t.verification_status not in ('reviewed','locked')
   or t.description is distinct from n.description or t.long_description is distinct from n.body
   or t.deprecated_at is not null or t.merged_into_id is not null or t.knowledge_published_at is null)
 then raise exception 'Published vocabulary or prose incomplete';end if;
end $assert$;
`;
  if (Buffer.byteLength(sql) > 900000) throw new Error('Publication batch exceeds API limit');
  const name = `kinktionary_explainers_${String(batches.length + 1).padStart(2, '0')}`;
  await writeFile(join(output, `${name}.sql`), sql);
  batches.push({ name, count: batch.length, bytes: Buffer.byteLength(sql), slugs: batch.map((entry) => entry.slug) });
}
const aliasPayload = ALIASES.map(([name, target]) => ({ name, slug: slugify(name), target }));
const aliasSql = header + `
create temp table _kink_alias on commit drop as
select * from jsonb_to_recordset(${quote(JSON.stringify(aliasPayload))}::jsonb) as x(name text,slug text,target text);
do $guard$ begin
 if exists(select 1 from _kink_alias n left join public.unified_tags t on t.slug=n.target and t.status='active' where t.id is null)
 then raise exception 'Alias target unavailable';end if;
end $guard$;
insert into public.tag_aliases(canonical_tag_id,alias_name,alias_slug,alias_type,review_status)
select t.id,n.name,n.slug,'synonym','approved' from _kink_alias n join public.unified_tags t on t.slug=n.target
on conflict(alias_slug) do update set canonical_tag_id=excluded.canonical_tag_id,alias_name=excluded.alias_name,review_status='approved';
update public.tag_aliases a set review_status='approved' from _kink_alias n,public.unified_tags t
where a.alias_slug=n.slug and t.slug=n.target and a.canonical_tag_id=t.id;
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

insert into public.tag_slug_redirects(old_slug,new_slug,tag_id)
select n.slug,n.target,t.id from _kink_alias n join public.unified_tags t on t.slug=n.target
where n.slug<>n.target and not exists(select 1 from public.unified_tags d where d.slug=n.slug and d.status='active')
on conflict(old_slug) do update set new_slug=excluded.new_slug,tag_id=excluded.tag_id;
`;
await writeFile(join(output, 'kinktionary_canonical_aliases.sql'), aliasSql);
batches.push({ name: 'kinktionary_canonical_aliases', count: aliasPayload.length, bytes: Buffer.byteLength(aliasSql) });
await writeFile(join(output, 'batches.json'), JSON.stringify(batches, null, 2) + '\n');
console.log({ concepts: records.length, uncertain: records.filter((entry) => entry.uncertain).length, batches: batches.length });
