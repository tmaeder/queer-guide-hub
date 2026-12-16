#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const copyHash = (description, body) => createHash('md5').update(`${description || ''}\n${body || ''}`).digest('hex');
export const reviewHash = entry => createHash('sha256').update(JSON.stringify([entry.description,entry.long_description,entry.meaning_uncertain,entry.sources])).digest('hex');
const proseWords = text => text.replace(/<[^>]*>/g, ' ').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
function sharesExtendedPassage(prose, source) {
  const words = proseWords(prose), evidence = proseWords(source), windows = new Set();
  for (let i = 0; i + 26 <= words.length; i++) windows.add(words.slice(i, i + 26).join(' '));
  for (let i = 0; i + 26 <= evidence.length; i++) if (windows.has(evidence.slice(i, i + 26).join(' '))) return true;
  return false;
}
const weakSources = /(?:kinkatlas\.ca|gayfetishgoth\.com|houseofkink\.pl|kinkfactor\.eu|kinkmind\.com|sak\.red|getcloser\.nz|consentculture\.community|lexeros\.com|slanglane\.com|properslang\.com|streetslang\.com|strafbuch\.de|urbandictionary\.com|legalclarity\.org|grokipedia\.com|jarofkinks\.com|cuffplay\.com|knowyourkinkcode\.com)$/i;
const unrelatedOntology = {
  alpha:['https://en.wikipedia.org/wiki/Alpha_TV','Q1971112','Television channel, unrelated to kink-role usage.'],
  boss:['https://en.wikipedia.org/wiki/Director','Q1162163','Occupation/disambiguation is not an exact identity for the negotiated role.'],
  cuckcake:['https://en.wikipedia.org/wiki/Cuckquean','Q132649172','Related terminology does not establish an exact identity for this compound label.'],
  'good-boy':['https://en.wikipedia.org/wiki/Good_Boy','Q16109807','Disambiguation and a music EP are unrelated to the adult praise/persona label.'],
  hermit:['https://en.wikipedia.org/wiki/Lazarus_Group','Q19284445','Cybermilitary organization, unrelated to role/persona usage.'],
  jester:['https://en.wikipedia.org/wiki/Jester','Q215548','Historical occupation is background imagery, not an exact kink-role identity.'],
  soroban:['https://en.wikipedia.org/wiki/Soroban','Q786993','Abacus sense does not identify the different equipment sense in the rope glossary.'],
};

export function validateResearch(entry) {
  if (!entry.review?.passed || !entry.review.automated || entry.review.human_reviewed !== false) throw Error(`Missing independent automated review: ${entry.slug}`);
  if (!['clarified', 'attributed_usage', 'unresolved'].includes(entry.resolution) || typeof entry.meaning_uncertain !== 'boolean') throw Error(`Invalid resolution: ${entry.slug}`);
  if ((entry.resolution === 'clarified') === entry.meaning_uncertain) throw Error(`Contradictory uncertainty: ${entry.slug}`);
  if (entry.meaning_uncertain && !entry.uncertainty_reason) throw Error(`Missing uncertainty explanation: ${entry.slug}`);
  if (typeof entry.description !== 'string' || entry.description.length < 35 || entry.description.length > 320 || typeof entry.long_description !== 'string' || entry.long_description.length < 250) throw Error(`Incomplete copy: ${entry.slug}`);
  if (/<(?!\/?(?:p|h2)>)[^>]*>|javascript:|data:/i.test(entry.long_description)) throw Error(`Unsafe markup: ${entry.slug}`);
  if (!Array.isArray(entry.sources)) throw Error(`Missing sources: ${entry.slug}`);
  for (const source of entry.sources) {
    const url = new URL(source.url);
    if (url.protocol !== 'https:' || /(?:^|\.)(?:fetlife\.com|queer\.guide|scribd\.com)$/.test(url.hostname)) throw Error(`Excluded source: ${entry.slug}`);
    if (!source.claim || !source.evidence_ids?.length || !source.accessed_at) throw Error(`Missing evidence provenance: ${entry.slug}`);
    const evidence = entry.evidence?.find(e => e.url === source.url);
    if (!evidence || source.evidence_ids.some(id => !evidence.units.some(unit => unit.id === id))) throw Error(`Unknown source evidence: ${entry.slug}`);
    if (evidence.units.some(unit => sharesExtendedPassage(`${entry.description} ${entry.long_description}`, unit.text))) throw Error(`Extended verbatim source passage: ${entry.slug}`);
    if (source.access === 'search_excerpt' && evidence.units.some(unit => /-{20,}|^.+ \(https?:\/\/.+\)\n/m.test(unit.text))) throw Error(`Joined search results are not source evidence: ${entry.slug}`);
  }
  if (entry.resolution === 'clarified' && !entry.sources.some(s => s.quality === 'reference_or_primary_candidate' && !weakSources.test(new URL(s.url).hostname))) throw Error(`Working glossaries cannot clear uncertainty: ${entry.slug}`);
  if (entry.resolution === 'attributed_usage' && !entry.sources.length) throw Error(`Unsupported attributed usage: ${entry.slug}`);
  if (!entry.final_evidence_check?.passed || entry.final_evidence_check.copy_hash !== reviewHash(entry)) throw Error(`Missing or stale final evidence check: ${entry.slug}`);
}

export function researchSql(records, round = 'first') {
  if (!['first', 'second'].includes(round)) throw Error('Unknown research round');
  const scopeCount = round === 'second' ? 233 : 286;
  const roundKey = round === 'second' ? 'kinktionary_research_round2_20261216' : 'kinktionary_research_20261216';
  const payload = JSON.stringify(records);
  if (payload.includes('$research$')) throw Error('Unexpected SQL delimiter');
  return `-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- Further independent-source research explicitly authorised for direct live publication.
-- All reviews are automated; human/specialist review is not asserted.
set local statement_timeout='600s';
select set_config('app.actor','editorial:kinktionary-research-${scopeCount}-20261216',true);
create temp table _kink_research on commit drop as
select * from jsonb_to_recordset($research$${payload}$research$::jsonb)
as x(slug text,name text,description text,body text,before_hash text,after_hash text,
 uncertain boolean,metadata jsonb,sources jsonb);

do $guard$ begin
 if exists(select 1 from _kink_research n left join public.unified_tags t on t.slug=n.slug
  where t.id is null or t.status<>'active' or t.knowledge_published_at is null
   or public.normalize_tag_slug(t.name) is distinct from public.normalize_tag_slug(n.name)
   or md5(coalesce(t.description,'')||E'\\n'||coalesce(t.long_description,'')) not in(n.before_hash,n.after_hash))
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
   jsonb_build_object('actor','editorial:kinktionary-research-${scopeCount}-20261216','authorization','Explicit user instruction to research all ${scopeCount} and update live'))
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
  source_review_note='Additional-source research and separately executed prose/evidence checks, 2026-12-16. Limited usages retain uncertainty; no human or specialist review asserted.',
  enrichment_status=coalesce(t.enrichment_status,'{}'::jsonb)||
   jsonb_build_object('kinktionary_20261215',coalesce(t.enrichment_status->'kinktionary_20261215','{}'::jsonb)||
    jsonb_build_object('meaning_uncertain',n.uncertain,'uncertainty_reason',n.metadata->'uncertainty_reason',
     'semantic_review',n.metadata->'review','additional_research','kinktionary_research_20261216'),
    'kinktionary_research_20261216',n.metadata,'${roundKey}',n.metadata,
    'kinktionary_direct_publication',jsonb_build_object('copy_hash',n.after_hash,
     'authorization','direct_user_authorization','review','automated; human review not asserted')),updated_at=now()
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

update public.tag_sources s set is_public=false,verified_at=now(),
 claim_summary=source->>'claim',official_title=source->>'publisher'
from _kink_research n join public.unified_tags t on t.slug=n.slug
cross join lateral jsonb_array_elements(n.sources) source
where s.tag_id=t.id and s.source_type='editorial:kinktionary-independent-research-20261216' and s.source_url=source->>'url';

do $assert$ begin
 if exists(select 1 from _kink_research n join public.unified_tags t on t.slug=n.slug
  where md5(coalesce(t.description,'')||E'\\n'||coalesce(t.long_description,''))<>n.after_hash
   or t.status<>'active' or t.knowledge_published_at is null or t.human_reviewed
   or t.enrichment_status->'kinktionary_direct_publication'->>'copy_hash' is distinct from n.after_hash
   or (t.enrichment_status->'kinktionary_20261215'->>'meaning_uncertain')::boolean is distinct from n.uncertain
   or (n.uncertain and t.source_review_status<>'required_missing')
   or (not n.uncertain and t.source_review_status<>'complete'))
 then raise exception 'Research publication verification failed';end if;
end $assert$;
`;
}

async function main() {
  const value = flag => process.argv[process.argv.indexOf(flag) + 1];
  for (const flag of ['--input', '--reviewed', '--output']) if (!process.argv.includes(flag)) throw Error(`${flag} required`);
  const input = JSON.parse(await readFile(value('--input'), 'utf8'));
  const round = process.argv.includes('--round') ? value('--round') : 'first';
  if (!['first', 'second'].includes(round)) throw Error('Unknown research round');
  const output = value('--output');
  await mkdir(output, { recursive: true });
  const records = [], audit = [];
  for (const original of input) {
    const entry = JSON.parse(await readFile(join(value('--reviewed'), original.slug + '.json'), 'utf8'));
    validateResearch(entry);
    const sources = entry.sources.map(({url,publisher,quality,access,sha256,accessed_at,evidence_ids}) => ({url,
      claim:entry.resolution==='unresolved'?'Contextual reference; not treated as confirmation of a settled kink meaning.':
        quality==='limited_working_glossary'?'Documents an attributed working-glossary usage; broader meaning remains qualified.':'Reference for the scoped explanation in the revised entry.',
      publisher,quality,access,sha256,accessed_at,evidence_ids}));
    const metadata = {resolution:entry.resolution,meaning_uncertain:entry.meaning_uncertain,uncertainty_reason:entry.uncertainty_reason || null,
      definition:entry.description,factual_points:[entry.description],sources,review:entry.review,final_evidence_check:entry.final_evidence_check,
      publication_authorization:`User explicitly requested additional-source research of all ${input.length} and direct live updates, 2026-12-16`,
      research_round:round,
      licence:'Original prose; no FetLife definitions copied or adapted.',checked_at:entry.review.at};
    if (unrelatedOntology[entry.slug]) {
      const [wikipedia_url,wikidata_id,reason]=unrelatedOntology[entry.slug];
      metadata.unrelated_ontology={wikipedia_url,wikidata_id,reason};
    }
    const before_hash = copyHash(original.previous.description, original.previous.long_description);
    const after_hash = copyHash(entry.description, entry.long_description);
    records.push({slug:original.slug,name:original.name,description:entry.description,body:entry.long_description,before_hash,after_hash,uncertain:entry.meaning_uncertain,metadata,sources});
    audit.push({slug:original.slug,name:original.name,queries:original.searches,source_pages:original.source_pages,before_hash,after_hash,...metadata,corrections:entry.corrections});
  }
  if (new Set(records.map(r=>r.slug)).size !== records.length) throw Error('Duplicate research slug');
  await writeFile(join(output,'audit.json'),JSON.stringify(audit,null,2)+'\n');
  await writeFile(join(output,'publication.json'),JSON.stringify(records,null,2)+'\n');
  const batches=[];
  for (let start=0;start<records.length;start+=80) {
    const batch=records.slice(start,start+80),name=`kinktionary_${round === 'second' ? 'round2_' : ''}independent_research_${String(batches.length+1).padStart(2,'0')}`;
    const sql=researchSql(batch, round);
    if (Buffer.byteLength(sql)>900000) throw Error('Research SQL exceeds API limit');
    await writeFile(join(output,name+'.sql'),sql);
    batches.push({name,count:batch.length,bytes:Buffer.byteLength(sql),slugs:batch.map(r=>r.slug)});
  }
  await writeFile(join(output,'batches.json'),JSON.stringify(batches,null,2)+'\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
