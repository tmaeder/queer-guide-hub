import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'libpg-query';
import { pathToFileURL } from 'node:url';
import { copyHash, reviewHash, validateResearch, researchSql } from './compile-kinktionary-research.mjs';

const checked = entry => ({...entry,final_evidence_check:{passed:true,copy_hash:reviewHash(entry)}});
const fixture = () => checked({
  slug:'example',description:'A precise original explanation of a documented community label.',
  long_description:'<p>A precise explanation of this community label, scoped to the directly documented use. Its specific meaning is distinguished from related vocabulary and does not establish additional roles or activities. The source describes the label in its own context, without establishing a universal hierarchy.</p>',
  resolution:'clarified',meaning_uncertain:false,uncertainty_reason:null,
  review:{passed:true,automated:true,human_reviewed:false},
  sources:[{url:'https://example.org/definition',claim:'A scoped definition.',quality:'reference_or_primary_candidate',evidence_ids:['page-1'],accessed_at:'2026-12-16T00:00:00Z'}],
  evidence:[{url:'https://example.org/definition',units:[{id:'page-1',text:'A directly documented definition.'}]}],
});

test('requires independent automated checks without pretending human review',()=>{
  validateResearch(fixture());
  assert.throws(()=>validateResearch({...fixture(),review:{passed:false}}),/Missing independent/);
  assert.throws(()=>validateResearch({...fixture(),review:{passed:true,automated:true,human_reviewed:true}}),/Missing independent/);
});
test('working glossary sources cannot clear uncertainty even when misclassified',()=>{
  const entry=fixture();
  entry.sources[0].url=entry.evidence[0].url='https://kinkatlas.ca/roles/example';
  assert.throws(()=>validateResearch(entry),/cannot clear uncertainty/);
  entry.resolution='attributed_usage';entry.meaning_uncertain=true;entry.uncertainty_reason='Broader usage remains uncorroborated.';
  validateResearch(checked(entry));
});
test('unknown source paragraphs and vocabulary-only sources are rejected',()=>{
  const entry=fixture();entry.sources[0].evidence_ids=['invented-id'];
  assert.throws(()=>validateResearch(entry),/Unknown source evidence/);
  entry.sources[0].url='https://fetlife.com/kinktionary/term';
  assert.throws(()=>validateResearch(entry),/Excluded source/);
});
test('search snippets from different pages cannot share source provenance',()=>{
  const entry=fixture();entry.sources[0].access='search_excerpt';
  entry.evidence[0].units[0].text='First result.\n------------------------------\nDifferent article (https://other.example/page)\nIts separate definition.';
  assert.throws(()=>validateResearch(entry),/Joined search results/);
});
test('unresolved meanings retain a precise explanation and safe original copy',()=>{
  const entry={...fixture(),resolution:'unresolved',meaning_uncertain:true,uncertainty_reason:'Exact compound-role meaning remains unestablished.',sources:[]};
  validateResearch(checked(entry));
  assert.throws(()=>validateResearch({...entry,meaning_uncertain:false}),/Contradictory/);
  assert.throws(()=>validateResearch({...entry,uncertainty_reason:null}),/Missing uncertainty/);
  assert.throws(()=>validateResearch({...entry,long_description:'<p onclick="bad()">'+entry.long_description+'</p>'}),/Unsafe markup/);
});
test('generated SQL parses and preserves publication/taxonomy/age gates',async()=>{
  const sql=researchSql([]);await parse(sql);
  assert.match(sql,/changed since capture/);
  assert.match(sql,/when n.uncertain then 'required_missing' else 'complete'/);
  assert.match(sql,/publication_mode='direct_user_authorization'/);
  assert.doesNotMatch(sql,/\b(?:publication_role|seo_indexable|is_adult|is_sensitive|source_required|category_id|knowledge_published_at)\s*=/i);
  assert.doesNotMatch(sql,/human_reviewed=true/);
});

test('transaction publishes sourced copy, keeps uncertainty holds and rejects concurrent changes', {skip:!process.env.PGLITE_MODULE},async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
  const db=new PGlite();
  const before='Previous body',summary='Previous summary';
  const records=[false,true].map((uncertain,index)=>({slug:'term-'+index,name:'Term '+index,description:'Updated precise description '+index,body:'<p>Updated substantive explanation '+index+'</p>',before_hash:copyHash(summary,before),after_hash:copyHash('Updated precise description '+index,'<p>Updated substantive explanation '+index+'</p>'),uncertain,metadata:{meaning_uncertain:uncertain,uncertainty_reason:uncertain?'Broader use remains unconfirmed.':null,review:{automated:true}},sources:[{url:'https://example.org/'+index,claim:'Supported definition.',publisher:'Example'}]}));
  try {
    await db.exec(`
      create schema api_private;
      create function api_private.knowledge_hash(jsonb) returns text language sql immutable as 'select md5($1::text)';
      create function public.normalize_tag_slug(text) returns text language sql immutable as 'select lower($1)';
      create table public.unified_tags(id uuid primary key,slug text,name text,status text,knowledge_published_at timestamptz,
       description text,short_description text,long_description text,description_i18n jsonb,human_reviewed boolean,
       prose_reviewed_at timestamptz,last_verified_at timestamptz,source_review_status text,source_review_note text,enrichment_status jsonb,updated_at timestamptz,
       publication_role text default 'article',is_adult boolean default true,source_required boolean default true,wikipedia_url text,wikidata_id text);
      create table public.knowledge_editorial_entries(id uuid,entity_type text,entity_id uuid);
      create table public.knowledge_editorial_proposals(id uuid default gen_random_uuid(),entry_id uuid,base_hash text,base_snapshot jsonb,patch jsonb,status text,checks jsonb,sources jsonb,reviewed_at timestamptz,review_note text,provenance jsonb,updated_at timestamptz,published_at timestamptz,publication_mode text,publication_snapshot jsonb);
      create table public.tag_sources(tag_id uuid,source_type text,source_url text,claim_summary text,official_title text,is_public boolean,verified_at timestamptz);
    `);
    for(let i=0;i<2;i++)await db.query("insert into public.unified_tags(id,slug,name,status,knowledge_published_at,description,long_description,description_i18n,human_reviewed,enrichment_status) values($1,$2,$3,'active',now(),$4,$5,'{}',false,'{}')",['00000000-0000-0000-0000-00000000000'+i,'term-'+i,'Term '+i,summary,before]);
    await db.exec("insert into public.knowledge_editorial_entries values('10000000-0000-0000-0000-000000000001','unified_tags','00000000-0000-0000-0000-000000000000'); insert into public.tag_sources(tag_id,source_type,source_url,is_public) values('00000000-0000-0000-0000-000000000000','old','https://example.org/wrong-subject',true)");
    await db.exec('begin;'+researchSql(records)+'commit;');
    const result=(await db.query('select slug,source_review_status,publication_role,is_adult,source_required,human_reviewed from public.unified_tags order by slug')).rows;
    assert.deepEqual(result.map(r=>r.source_review_status),['complete','required_missing']);
    assert.ok(result.every(r=>r.publication_role==='article'&&r.is_adult&&r.source_required&&!r.human_reviewed));
    assert.equal((await db.query("select count(*)::int as n from public.unified_tags where enrichment_status->'kinktionary_direct_publication'->>'copy_hash'=md5(coalesce(description,'')||E'\\n'||coalesce(long_description,'')) and enrichment_status->'kinktionary_direct_publication'->>'authorization'='direct_user_authorization'")).rows[0].n,2);
    assert.equal((await db.query("select count(*)::int as n from public.knowledge_editorial_proposals where status='published' and publication_mode='direct_user_authorization'")).rows[0].n,1);
    assert.equal((await db.query("select count(*)::int as n from public.tag_sources where source_type='editorial:kinktionary-independent-research-20261216' and not is_public")).rows[0].n,2);
    assert.equal((await db.query('select count(*)::int as n from public.tag_sources where is_public')).rows[0].n,1);
    await db.exec('begin;'+researchSql(records)+'commit;');
    assert.equal((await db.query('select count(*)::int as n from public.knowledge_editorial_proposals')).rows[0].n,1);
    await db.exec("update public.unified_tags set description='Concurrent editorial change' where slug='term-0'");
    await assert.rejects(db.exec('begin;'+researchSql(records)+'commit;'),/changed since capture/);
    await db.exec('rollback');
  }finally{await db.close();}
});

test('any prose change invalidates the final source check',()=>{const entry=fixture();entry.description+=' Changed after review.';assert.throws(()=>validateResearch(entry),/stale final evidence check/);});

test('second research round records the current authorization and keeps a separate audit key',async()=>{
  const sql=researchSql([], 'second');await parse(sql);
  assert.match(sql,/editorial:kinktionary-research-233-20261216/);
  assert.match(sql,/'kinktionary_research_round2_20261216'/);
  assert.match(sql,/'kinktionary_direct_publication'/);
  assert.throws(()=>researchSql([], 'untrusted'),/Unknown research round/);
});

test('malformed allowed tags cannot carry HTML event attributes',()=>{
  for (const tag of ['<p/onmouseover="bad()">','<h2/onmouseover="bad()">']) {
    const entry=fixture();
    entry.long_description=entry.long_description.replace('<p>',tag);
    assert.throws(()=>validateResearch(checked(entry)),/Unsafe markup/);
  }
});

test('extended source passages cannot be published as original prose',()=>{
  const entry=fixture();
  entry.evidence[0].units[0].text=entry.long_description;
  assert.throws(()=>validateResearch(entry),/Extended verbatim source passage/);
  entry.evidence[0].units[0].text='A precise explanation of this community label.';
  validateResearch(entry);
});
