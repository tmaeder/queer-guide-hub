import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parse } from 'libpg-query';
import { pathToFileURL } from 'node:url';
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
    return {sql:await readFile(join(root,'out','kinktionary_explainers_01.sql'),'utf8'),aliasSql:await readFile(join(root,'out','kinktionary_canonical_aliases.sql'),'utf8'),publication:JSON.parse(await readFile(join(root,'out','publication.json'),'utf8'))};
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

test('the PostgreSQL identity guard accepts regenerated IDs but rejects a different canonical name', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
  const database = new PGlite();
  try {
    const { sql } = await compile();
    const guard = sql.match(/do \$guard\$[\s\S]*?end \$guard\$;/)[0];
    await database.exec(`
      create table public.unified_tags(id uuid,slug text,name text);
      create table public.tag_categories(slug text);
      create table _kink_copy(slug text,name text,expected_id uuid,category_id uuid,category_slug text);
      create function public.normalize_tag_slug(text) returns text language sql immutable as 'select lower($1)';
      insert into public.tag_categories values('consent-negotiation');
    `);
    await database.query('insert into _kink_copy values($1,$2,$3,null,$4)', ['test-vocabulary', "O'Reilly Test", '00000000-0000-0000-0000-000000000001', 'consent-negotiation']);
    await database.query('insert into public.unified_tags values($1,$2,$3)', ['00000000-0000-0000-0000-000000000002', 'test-vocabulary', "O'Reilly Test"]);
    await database.exec(guard);
    await database.exec('delete from public.unified_tags');
    await database.exec(guard);
    await database.query('insert into public.unified_tags values($1,$2,$3)', ['00000000-0000-0000-0000-000000000002', 'test-vocabulary', 'An unrelated concept']);
    await assert.rejects(database.exec(guard), /Canonical identity changed since capture/);
  } finally {
    await database.close();
  }
});

test('redirect sequence repair handles explicit snapshot IDs without rewinding a newer counter', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
  const { aliasSql } = await compile();
  const mergeSql = await readFile(new URL('../../supabase/migrations/20261215205500_kinktionary_merge_duplicate_equipment_concept.sql', import.meta.url), 'utf8');
  for (const sql of [aliasSql, mergeSql]) {
  const database = new PGlite();
  try {
    const repair = sql.match(/do \$sequence\$[\s\S]*?end \$sequence\$;/)[0];
    await database.exec('create table public.tag_slug_redirects(id bigserial primary key,old_slug text); insert into public.tag_slug_redirects(id) values(1),(2),(3);');
    await database.exec(repair);
    let result = await database.query("insert into public.tag_slug_redirects(old_slug) values('first') returning id");
    assert.equal(Number(result.rows[0].id),4);
    await database.exec("select setval(pg_get_serial_sequence('public.tag_slug_redirects','id'),100,true)");
    await database.exec(repair);
    result = await database.query("insert into public.tag_slug_redirects(old_slug) values('second') returning id");
    assert.equal(Number(result.rows[0].id),101);
  } finally {
    await database.close();
  }
  }
});
