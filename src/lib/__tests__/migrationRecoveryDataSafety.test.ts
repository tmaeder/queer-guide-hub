import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const jaxx = '67a1e0cc-9ac4-4205-8974-41ff8ae14cfc',
  man = 'c3486c27-ba1f-4b52-addc-e6a13bca53c3',
  belper = 'ceb28c32-0000-4000-8000-000000000000',
  dup = '8d76693c-0000-4000-8000-000000000000',
  ctag = '00000000-0000-4000-8000-000000000001',
  stag = '00000000-0000-4000-8000-000000000002';
it('keeps exact venue identity guard, unrelated records, review gate and human help-text edits intact through recovery', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
 create table public.venues(id uuid primary key, name text, address text, state text, hours jsonb, amenities text[], tags text[], category text, enrichment_status jsonb, duplicate_of_id uuid, visibility text);
 create unique index venue_fixture_name on public.venues(name) where duplicate_of_id is null;
 create unique index venue_fixture_address on public.venues(address) where duplicate_of_id is null;
 create table public.unified_tags(id uuid primary key,slug text,status text,merged_into_id uuid);
 create table public.unified_tag_assignments(tag_id uuid, entity_id uuid, entity_type text, assignment_source text,evidence jsonb,reviewed_at timestamptz, primary key(tag_id,entity_id,entity_type));
 create table public.tag_suggestions(entity_type text,entity_id uuid,tag_id uuid,suggested_tag_name text,source text,status text,confidence numeric,reason text,reviewed_at timestamptz,unique(entity_id,entity_type,suggested_tag_name));
 create table public.entity_review_queue(entity_type text,entity_id uuid,field text,proposed_value jsonb,citations jsonb,confidence numeric,model text,status text);
 create table public.pipeline_explanations(key text primary key,title text,body text,what_now text,severity text);
 insert into public.venues(id,name,address,state,hours,amenities,tags,category,enrichment_status,visibility) values
 ('${jaxx}','The Jaxx Club','Sex Shops/Blue Movies',null,'{"source":"spartacus","display":"12-3, Sun 13-3h"}','{}','{sauna}','shop','{}','public'),
 ('${man}','Man Moviethek','Vereinstraße 22','North Rhine-Westphalia','{"source":"google_maps"}','{}','{cruising}','bar','{}','public'),
 ('${belper}','UK donor fixture','UK fixture','UK',null,'{}','{}','shop','{}','public'),
 ('${dup}','The Jaxx','Motzstraße 19','Berlin',null,'{}','{}','shop','{}','members');
 insert into public.unified_tags values('${ctag}','cruising','active',null),('${stag}','sauna','active',null);
 `);
    const other = async () =>
      (await db.query('select * from public.venues where id in ($1,$2) order by id', [belper, dup]))
        .rows;
    const before = await other();
    const patch = readFileSync(
      'supabase/migrations/99991798512624_berlin_the_jaxx_google_comparison.sql',
      'utf8',
    );
    await db.exec('begin;' + patch + 'commit;');
    const result = (await db.query('select * from public.venues where id=$1', [jaxx])).rows[0];
    expect(result).toMatchObject({
      name: 'The Jaxx Club',
      address: 'Sex Shops/Blue Movies',
      state: 'Berlin',
      category: 'bar',
      visibility: 'public',
      tags: ['cruising'],
      hours: { display: 'Daily 12:00-03:00' },
    });
    expect(await other()).toEqual(before);
    const review = (
      await db.query('select field,status from public.entity_review_queue where entity_id=$1', [
        jaxx,
      ])
    ).rows;
    expect(review).toEqual([{ field: 'accessibility_attributes', status: 'open' }]);
    const snapshot = async () =>
      (
        await db.query<{ v: unknown }>(
          "select jsonb_build_object('venues',(select jsonb_agg(to_jsonb(v) order by id) from venues v),'tags',(select jsonb_agg(to_jsonb(a) order by entity_id,tag_id) from unified_tag_assignments a),'suggestions',(select jsonb_agg(to_jsonb(s) order by entity_id,tag_id) from tag_suggestions s),'reviews',(select jsonb_agg(to_jsonb(q)) from entity_review_queue q)) v",
        )
      ).rows[0].v;
    const once = await snapshot();
    await db.exec('begin;' + patch + 'commit;');
    expect(await snapshot()).toEqual(once);
    const g = readFileSync(
      'supabase/migrations/99991798524287_gayout_postal_conflict_explanation.sql',
      'utf8',
    );
    await db.exec(g);
    const first = (await db.query('select * from pipeline_explanations')).rows;
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ severity: 'blocking' });
    await db.exec("update pipeline_explanations set title='Human edit'");
    await db.exec(g);
    expect((await db.query('select title from pipeline_explanations')).rows[0]).toMatchObject({
      title: 'Human edit',
    });
  } finally {
    await db.close();
  }
}, 30000);
