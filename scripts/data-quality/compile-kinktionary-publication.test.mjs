import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parse } from 'libpg-query';
const execute = promisify(execFile);
const command = new URL('./compile-kinktionary-publication.mjs', import.meta.url).pathname;
async function compile(overrides = {}, factOverrides = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kink-publication-'));
  await mkdir(join(root, 'reviewed'));
  const entry = {slug:'test-vocabulary',name:"O'Reilly Test",source_pages:['/kinktionary/consent/test'],sections:['consent'],existing_id:null,existing_status:null,existing_category_id:null,definition_status:'editorial-anchor',...factOverrides};
  const copy = {slug:entry.slug,description:'An original explanation of a vocabulary concept.',long_description:'<p>An original educational explanation with useful conceptual distinctions.</p>',meaning_uncertain:false,review:{passed:true},final_edit:{passed:true},...overrides};
  await writeFile(join(root,'input.json'),JSON.stringify([entry]));
  await writeFile(join(root,'reviewed',entry.slug+'.json'),JSON.stringify(copy));
  try {
    await execute(process.execPath,[command,'--input',join(root,'input.json'),'--reviewed',join(root,'reviewed'),'--output',join(root,'out')]);
    return {sql:await readFile(join(root,'out','kinktionary_explainers_01.sql'),'utf8'),publication:JSON.parse(await readFile(join(root,'out','publication.json'),'utf8'))};
  } finally { await rm(root,{recursive:true,force:true}); }
}
test('compiles valid PostgreSQL and preserves quotes, identity guard and uncertainty source gate',async()=>{
  const {sql,publication}=await compile();
  await parse(sql);
  assert.equal(publication[0].name,"O'Reilly Test");
  assert.match(sql,/Canonical identity changed since capture/);
  assert.match(sql,/when n\.uncertain then 'required_missing'/);
  assert.match(sql,/app.actor/);
  assert.doesNotMatch(sql,/update set\s+name=/i);
});
test('a first review cannot substitute for the independent final edit',async()=>{
  await assert.rejects(compile({final_edit:undefined}),/Missing independent final edit/);
});
test('a failed semantic review cannot be published',async()=>{
  await assert.rejects(compile({review:{passed:false}}),/Unreviewed entry/);
});
test('an uncorroborated meaning cannot become a confident definition',async()=>{
  await assert.rejects(compile({}, {definition_status:'unknown'}),/Uncorroborated meaning/);
  const {publication}=await compile({meaning_uncertain:true},{definition_status:'unknown'});
  assert.equal(publication[0].uncertain,true);
});
test('unsafe markup and internal editorial language cannot enter public prose',async()=>{
  await assert.rejects(compile({long_description:'<p onmouseover="bad()">A body.</p>'}),/Invalid prose/);
  await assert.rejects(compile({long_description:'<p>The supplied definition says nothing else.</p>'}),/Editorial machinery/);
});
