import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
const read = (p: string) => readFileSync(p, 'utf8');
const city = '43a4c403-3b16-4356-856a-9f9c0d3eaced';
const country = '41333f33-91c3-4e82-b9c7-29d0a7a20e61';
const reviewIds = [
  'f4c27d17-5b35-4bc3-88a2-24ce9e9bef29',
  'e1781780-97d9-4c9a-97a3-cc9ad1513987',
  '79f53871-8aac-4232-abd1-efb6b6e0d12d',
];
const db = new PGlite();
type Scope = {
  case_id: string;
  venue_id: string;
  receipt_id: string;
  source_hash: string;
  venue_name: string;
  current_address: string;
  source_entity: string;
  official_url: string;
};
type Context = {
  venue_id: string;
  fingerprint: string;
  official_url: string;
  postal_code: string;
  next_state: string;
};
const context = async (id: string) =>
  (
    await db.query<{ value: Context | null }>(
      'select public.get_caba_region_review_context($1) value',
      [id],
    )
  ).rows[0].value;
const save = (
  id: string,
  c: Context,
  valid = true,
  url = c.official_url,
  source = 'Official public operator confirms exact street in the autonomous city of Buenos Aires.',
) =>
  db.query('select public.save_caba_region_review($1,$2,$3,$4,$5)', [
    id,
    c.fingerprint,
    url,
    source,
    valid,
  ]);
const row = async (id: string) =>
  (
    await db.query<{ v: Record<string, unknown> }>(
      'select to_jsonb(v) v from venues v where id=$1',
      [id],
    )
  ).rows[0].v;
const sourceRow = async (id: string) =>
  (
    await db.query<{ v: Record<string, unknown> }>(
      'select to_jsonb(s) v from venue_sources s where venue_id=$1',
      [id],
    )
  ).rows[0].v;
const audit = async () =>
  (await db.query<{ n: number }>('select count(*)::int n from admin_review_repairs')).rows[0].n;
const scopes: Scope[] = [];
beforeAll(async () => {
  await db.exec(read('src/lib/__tests__/fixtures/cabaRegionOnlySchema.sql'));
  for (const name of [
    '99991798486100_review_venue_location_only.sql',
    '99991798550772_nearby_review_cities.sql',
    '99991798550773_review_location_duplicate.sql',
    '99991798570371_review_venue_region_location_only.sql',
  ])
    await db.exec(read('supabase/migrations/' + name));
  // Exact existing source receipt helper only, never call earlier reconciler migration.
  const src = read(
    'supabase/migrations/99991798482100_city_link_preserve_conflicting_source_state.sql',
  );
  await db.exec(src.split('-- Patch the current mapping-groups reconciler')[0]);
  await db.exec(read('supabase/migrations/99991798615605_review_caba_region_only.sql'));
  const guard = (
    await db.query<{ h: string }>(
      "select md5(prosrc) h from pg_proc where oid='api_private.review_venue_region_location_current_evidence(uuid,uuid)'::regprocedure",
    )
  ).rows[0].h;
  expect(guard).toBe('ba8e287a9e961ecaed6c45f1c00d04b5');
  const sourceGuard = (
    await db.query<{ h: string }>(
      "select md5(prosrc) h from pg_proc where oid='api_private.city_link_state_receipt_conflicts(uuid,text)'::regprocedure",
    )
  ).rows[0].h;
  expect(sourceGuard).toBe('5b84e7af0f6ed31ab156cf03a27e48d7');
  await db.query("insert into countries values($1,'AR')", [country]);
  await db.query(
    "insert into cities(id,name,country_id,region_name,region_code,latitude,longitude) values($1,'Buenos Aires',$2,'Autonomous City of Buenos Aires','AR-C',-34.6,-58.4)",
    [city, country],
  );
  for (const id of reviewIds) {
    const x = (
      await db.query<Scope>('select * from api_private.caba_region_review_scope($1)', [id])
    ).rows[0];
    scopes.push(x);
    // Disposable synthetic row: exact allowlist identity and old address, synthetic
    // receipt payload, not production data or production access.
    await db.query(
      `insert into venues(id,name,slug,city_id,country_id,city,country,state,postal_code,address,category,seo_indexable,data_source,external_id) values($1,$2,$3,$4,$5,'Buenos Aires','AR','Buenos Aires','1089',$6,'other',false,'unknown',$7)`,
      [x.venue_id, x.venue_name, 'test-' + id, city, country, x.current_address, x.source_entity],
    );
    await db.query(
      "insert into venue_sources(id,venue_id,payload,source_slug,source_entity_id,payload_hash) values($1,$2,'{}','unknown',$3,$4)",
      [x.receipt_id, x.venue_id, x.source_entity, x.source_hash],
    );
    await db.query(
      `insert into review_queue select $1,v.id,'venue','city_link_conflict','pending',jsonb_build_object('reason','region conflict','restricted',false,'hard_blocker',true,'expected_region','AR-B','evidence',md5(concat_ws('|',v.city_id,v.country_id,'region conflict',v.state,v.city,c.region_code,'AR-B',v.latitude::float8,v.longitude::float8,v.safety_gated))) from venues v join cities c on c.id=v.city_id where v.id=$2`,
      [id, x.venue_id],
    );
    await db.query(
      "insert into admin_review_cases values($1,'record','ready','admin',true,1,'general-review',jsonb_build_array(jsonb_build_object('id',$2::text,'entity_id',$3::text,'queue_type','general-review')),'fixture')",
      [x.case_id, id, x.venue_id],
    );
  }
  await db.exec(
    "select set_config('test.uid','ff000000-0000-0000-0000-000000000900',false);select set_config('test.role','admin',false);",
  );
}, 30000);
afterAll(async () => {
  await db.close();
});
async function asRole<T>(role: string, fn: () => Promise<T>) {
  await db.exec('set role ' + role);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}
describe('exact CABA region-only pilot', () => {
  it('denies direct internal helper and public calls by anon, service or nonstaff; admin context is scoped', async () => {
    const id = reviewIds[0];
    for (const role of ['anon', 'service_role']) {
      const acl = (
        await db.query<{ allowed: boolean }>(
          "select has_function_privilege($1,'public.save_caba_region_review(uuid,text,text,text,boolean)','EXECUTE') allowed",
          [role],
        )
      ).rows[0];
      expect(acl.allowed).toBe(false);
    }
    for (const role of ['anon', 'service_role'])
      await asRole(role, async () => {
        await expect(context(id)).rejects.toThrow(/permission denied/);
      });
    await db.exec("select set_config('test.role','user',false)");
    await asRole('authenticated', async () => {
      await expect(context(id)).rejects.toThrow(/Admin account required/);
    });
    await db.exec("select set_config('test.role','admin',false)");
    await asRole('authenticated', async () => {
      await expect(
        db.query('select api_private.caba_region_review_scope($1)', [id]),
      ).rejects.toThrow(/permission denied/);
      expect(await context('00000000-0000-0000-0000-000000000000')).toBeNull();
      expect((await context(id))?.next_state).toBe('Autonomous City of Buenos Aires');
    });
  });
  it('denies confirmation, source URL and stale note without writing', async () => {
    const id = reviewIds[0],
      c = (await context(id))!;
    await expect(asRole('authenticated', () => save(id, c, false))).rejects.toThrow(/Confirm/);
    await expect(
      asRole('authenticated', () => save(id, c, true, 'https://example.test/')),
    ).rejects.toThrow(/Confirm/);
    await expect(
      asRole('authenticated', () => save(id, c, true, c.official_url, 'no')),
    ).rejects.toThrow(/Confirm/);
    expect(await audit()).toBe(0);
  });
  it('refuses ineligible flags, prior decisions, grouping, receipt and region conflict, and exact state drift', async () => {
    const id = reviewIds[0],
      x = scopes[0];
    const cases: [string, string][] = [
      [
        'update venues set safety_gated=true where id=$1',
        'update venues set safety_gated=false where id=$1',
      ],
      [
        'update venues set gated_location_private=true where id=$1',
        'update venues set gated_location_private=false where id=$1',
      ],
      [
        "update venues set website='https://private.example/' where id=$1",
        'update venues set website=null where id=$1',
      ],
      [
        "update venues set review_status='archived' where id=$1",
        "update venues set review_status='approved' where id=$1",
      ],
      ['update venues set latitude=1 where id=$1', 'update venues set latitude=null where id=$1'],
      [
        "update venues set organization_id='ff000000-0000-0000-0000-000000000001' where id=$1",
        'update venues set organization_id=null where id=$1',
      ],
      [
        "update venues set postal_code='1234' where id=$1",
        "update venues set postal_code='1089' where id=$1",
      ],
      [
        'update venues set seo_indexable=true where id=$1',
        'update venues set seo_indexable=false where id=$1',
      ],
    ];
    for (const [set, undo] of cases) {
      await db.query(set, [x.venue_id]);
      expect(await context(id)).toBeNull();
      await db.query(undo, [x.venue_id]);
    }
    for (const [set, undo] of [
      [
        "update review_queue set status='resolved' where id=$1",
        "update review_queue set status='pending' where id=$1",
      ],
      [
        'update review_queue set details=details||\'{"restricted":true}\' where id=$1',
        'update review_queue set details=details||\'{"restricted":false}\' where id=$1',
      ],
      [
        'update review_queue set details=details||\'{"member_count":2}\' where id=$1',
        "update review_queue set details=details-'member_count' where id=$1",
      ],
    ]) {
      await db.query(set, [id]);
      expect(await context(id)).toBeNull();
      await db.query(undo, [id]);
    }
    await db.query('update admin_review_cases set active=false where id=$1', [x.case_id]);
    expect(await context(id)).toBeNull();
    await db.query('update admin_review_cases set active=true,review_member_count=2 where id=$1', [
      x.case_id,
    ]);
    expect(await context(id)).toBeNull();
    await db.query('update admin_review_cases set review_member_count=1 where id=$1', [x.case_id]);
    await db.query("update cities set region_code='AR-B' where id=$1", [city]);
    expect(await context(id)).toBeNull();
    await db.query("update cities set region_code='AR-C' where id=$1", [city]);
    await db.query("update venue_sources set payload_hash='changed' where id=$1", [x.receipt_id]);
    expect(await context(id)).toBeNull();
    await db.query(
      'update venue_sources set payload_hash=$2,payload=\'{"raw":{"state":"Buenos Aires"}}\' where id=$1',
      [x.receipt_id, x.source_hash],
    );
    expect(await context(id)).toBeNull();
    await db.query("update venue_sources set payload='{}' where id=$1", [x.receipt_id]);
    await db.query(
      "insert into events(id,venue_id) values('ff000000-0000-0000-0000-000000000333',$1)",
      [x.venue_id],
    );
    expect(await context(id)).toBeNull();
    await db.exec("delete from events where id='ff000000-0000-0000-0000-000000000333'");
    expect(await context(id)).not.toBeNull();
    expect(await audit()).toBe(0);
  });
  it('invalidates fingerprint on inline row/source mutation and rolls back unexpected native-trigger effects', async () => {
    const id = reviewIds[0],
      x = scopes[0],
      c = (await context(id))!;
    await db.query('update venues set is_featured=true where id=$1', [x.venue_id]);
    await expect(save(id, c)).rejects.toThrow(/Review evidence changed/);
    await db.query('update venues set is_featured=false where id=$1', [x.venue_id]);
    const c2 = (await context(id))!;
    await db.query('update venue_sources set payload=\'{"fixture":true}\' where id=$1', [
      x.receipt_id,
    ]);
    await expect(save(id, c2)).rejects.toThrow(/Review evidence changed/);
    await db.query("update venue_sources set payload='{}' where id=$1", [x.receipt_id]);
    await db.exec("select set_config('test.bad','on',false)");
    await expect(save(id, (await context(id))!)).rejects.toThrow(/no correction was saved/);
    await db.exec("select set_config('test.bad','after',false)");
    await expect(save(id, (await context(id))!)).rejects.toThrow(/no correction was saved/);
    await db.exec("select set_config('test.bad','off',false)");
    expect((await row(x.venue_id)).state).toBe('Buenos Aires');
    expect(await audit()).toBe(0);
  });
  for (const id of reviewIds)
    it('corrects only state and updated_at for exact allowlisted case ' + id, async () => {
      const c = (await context(id))!,
        x = scopes.find((s) => s.venue_id === c.venue_id)!;
      const before = await row(c.venue_id),
        source = await sourceRow(c.venue_id);
      await asRole('authenticated', () => save(id, c));
      const after = await row(c.venue_id);
      expect(after).toEqual({
        ...before,
        state: 'Autonomous City of Buenos Aires',
        updated_at: after.updated_at,
      });
      expect(await sourceRow(c.venue_id)).toEqual(source);
      expect(
        (await db.query<{ status: string }>('select status from review_queue where id=$1', [id]))
          .rows[0].status,
      ).toBe('pending');
      expect(
        (
          await db.query<{ active: boolean }>('select active from admin_review_cases where id=$1', [
            x.case_id,
          ])
        ).rows[0].active,
      ).toBe(true);
      expect(await context(id)).toBeNull();
      await expect(save(id, c)).rejects.toThrow(/Review evidence changed/);
    });
  it('writes exactly three minimal repairs', async () => expect(await audit()).toBe(3));
});
