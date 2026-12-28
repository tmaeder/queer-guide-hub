/**
 * Branches of one health provider share a name and a website. The nightly duplicate check
 * merged them, and the weekly import created every merged branch again.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = 'supabase/migrations';
const sql = readFileSync(
  `${DIR}/${readdirSync(DIR).find((f) => f.endsWith('_aids_ch_branch_locations.sql'))}`,
  'utf8',
);
const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
let db: PGlite;

const org = (n: number, dir: string | null, no: string | null, city: number, o: object = {}) => {
  const row = { name: 'PROFA', status: 'active', dup: null as number | null, ...o };
  return db.query(
    `insert into organizations(id,name,city_id,website_domain,status,duplicate_of_id,field_provenance,created_at)
     values($1,$2,$3,'profa.ch',$4,$5,$6,'2026-08-30'::timestamptz + $7 * interval '1 day')`,
    [
      id(n),
      row.name,
      id(90 + city),
      row.status,
      row.dup && id(row.dup),
      JSON.stringify(dir ? { source: { name: dir, external_id: no } } : {}),
      n,
    ],
  );
};
const audit = (drop: number, keep: number, actor: number | null = null) =>
  db.query(
    `insert into entity_merge_audit(entity_type,drop_id,keep_id,actor) values('organization',$1,$2,$3)`,
    [id(drop), id(keep), actor && id(actor)],
  );
const parent = async (n: number) =>
  (
    await db.query<{ d: string | null }>(
      'select duplicate_of_id as d from organizations where id=$1',
      [id(n)],
    )
  ).rows[0].d;
const commit = async (dir: string, no: string) =>
  (
    await db.query<{ r: string }>('select commit_health_service_org($1) as r', [
      JSON.stringify({ external_id: no, source: { name: dir } }),
    ])
  ).rows[0].r;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema api_private;
    create table organizations(id uuid primary key default gen_random_uuid(),name text,city_id uuid,website_domain text,
      status text,duplicate_of_id uuid,field_provenance jsonb default '{}',completeness_score int,created_at timestamptz default now());
    create table entity_merge_audit(id uuid primary key default gen_random_uuid(),entity_type text,drop_id uuid,keep_id uuid,
      actor uuid,undone_at timestamptz,created_at timestamptz default now());
    create table tag_sync(org uuid);
    create function dedup_despace(t text) returns text language sql immutable as $$ select lower(replace(t,' ','')) $$;
    create function api_private.sync_service_access_tags(o uuid,p jsonb) returns void language sql as $$ insert into tag_sync values(o) $$;
    create function api_private.unmerge_entities(a uuid,f boolean) returns void language sql as $$
      update organizations set duplicate_of_id=null where id=(select drop_id from entity_merge_audit where id=a);
      update entity_merge_audit set undone_at=now() where id=a $$;
    create function _organization_merge_core(k uuid,d uuid,a uuid) returns void language sql as $$
      update organizations set duplicate_of_id=k where id=d $$;
    create function api_private.import_text_issue(p_name text,p_description text) returns text language sql as $f$
  select case when btrim(coalesce(p_name,'')) ~* '^(zz[[:space:]]|test\\M|qa\\M)' then 'test_record' end $f$;
    create function commit_health_service_org(p jsonb) returns uuid language plpgsql as $f$
declare v_id uuid; v_ext text:=p->>'external_id'; v_source text:=p->'source'->>'name'; v_matched_ext boolean;
begin
  select o.id into v_id from organizations o where o.field_provenance->'source'->>'external_id'=v_ext
    and o.field_provenance->'source'->>'name'=v_source and o.duplicate_of_id is null limit 1;
  v_matched_ext := v_id is not null;
  if v_id is null then
    insert into organizations(name,status,field_provenance) values('new','draft',jsonb_build_object('source',p->'source')) returning id into v_id;
  end if;
  return v_id;
end $f$;
    create function api_private.run_dedup_truth_sweep(t text,m text,c integer) returns bigint language plpgsql as $f$
declare q text; n bigint;
begin
  q := case t
  when 'organization' then $q$
    with live as (
      select id, name, city_id, website_domain, public.dedup_despace(name) dsp,
             completeness_score::numeric q, false::boolean f, created_at::timestamptz c
      from public.organizations
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, true is_auto
    from live a join live b on a.id < b.id and a.dsp = b.dsp
      and ((a.website_domain is not null and a.website_domain = b.website_domain)
           or (a.city_id is not null and a.city_id = b.city_id))
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'group' then 'select 1' end;
  execute 'select count(*) from ('||q||') x' into n; return n;
end $f$;`);
  await org(1, 'aids-ch', '42', 1); // Renens, the row everything went into
  await org(2, 'aids-ch', '49', 2, { dup: 1 }); // Nyon, original
  await org(3, 'aids-ch', '49', 2, { dup: 1, status: 'draft' }); // Nyon, a later copy
  await org(4, 'aids-ch', '49', 2, { status: 'draft' }); // Nyon, this week's copy
  await org(5, 'aids-ch', '50', 1, { dup: 1 }); // same city: may be the same place
  await org(6, 'aids-ch', '51', 3, { dup: 1 }); // merged by a person
  await audit(2, 1);
  await audit(3, 1);
  await audit(5, 1);
  await audit(6, 1, 77);
  await db.exec(sql);
}, 30_000);
afterAll(() => db.close());

describe('branches in the Swiss health directory', () => {
  it('brings back the first row of a branch and folds the open copy into it', async () => {
    expect(await parent(2)).toBeNull();
    expect(await parent(4)).toBe(id(2));
    expect(await parent(3)).toBe(id(1));
    expect((await db.query('select org from tag_sync')).rows).toEqual([{ org: id(2) }]);
  });

  it('leaves merges in the same city and merges by a person alone', async () => {
    expect(await parent(5)).toBe(id(1));
    expect(await parent(6)).toBe(id(1));
  });

  it('does not create an entry again that was merged', async () => {
    expect(await commit('aids-ch', '51')).toBe(id(1));
    expect(await commit('aids-ch', '49')).toBe(id(2));
    const before = await db.query('select 1 from organizations');
    expect(await commit('other-directory', '51')).not.toBe(id(1));
    expect((await db.query('select 1 from organizations')).rows).toHaveLength(
      before.rows.length + 1,
    );
  });

  it('pairs two directories, never two numbers of one directory', async () => {
    const pairs = async () =>
      (
        await db.query<{ n: number }>(
          `select api_private.run_dedup_truth_sweep('organization','dry_run',1)::int as n`,
        )
      ).rows[0].n;
    expect(await pairs()).toBe(0);
    await org(8, 'european-test-finder', 'profa-nyon', 2);
    expect(await pairs()).toBe(2);
  });

  it('accepts the testing site TEST-IN and still refuses test records', async () => {
    const issue = async (n: string) =>
      (
        await db.query<{ r: string | null }>('select api_private.import_text_issue($1,null) as r', [
          n,
        ])
      ).rows[0].r;
    expect(await issue('TEST-IN')).toBeNull();
    for (const n of ['Test', 'test event', 'Test-inhalt', 'QA run', 'zz probe'])
      expect(await issue(n)).toBe('test_record');
  });
});
