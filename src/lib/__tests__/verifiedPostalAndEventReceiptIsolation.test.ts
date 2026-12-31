/** Synthetic regression coverage preserving #7617 and #7671 in #7654.
 * Only disposable in-memory databases; no application DB URL, network,
 * scheduler or private location payload. No production writer/wrapper call. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { expect, it } from 'vitest';

const root = process.cwd();
const migration = (name: string) =>
  readFileSync(join(root, 'supabase', 'migrations', name), 'utf8');
const fixture = (name: string) =>
  readFileSync(join(root, 'supabase', 'tests', 'isolated', name), 'utf8');

function exactDefinition(source: string, signature: string, delimiter: string) {
  const marker = 'function ' + signature + '(';
  const start = source.toLowerCase().indexOf(marker);
  if (start < 0 || source.toLowerCase().indexOf(marker, start + marker.length) >= 0) {
    // Revokes also mention FUNCTION <signature>; only CREATE lines count.
    const matches = source
      .toLowerCase()
      .split('\n')
      .filter(
        (line) =>
          line.startsWith('create ' + marker) || line.startsWith('create or replace ' + marker),
      );
    if (matches.length !== 1) throw new Error('Unexpected definition count: ' + signature);
  }
  const line = source.lastIndexOf('\n', start) + 1;
  const end = source.indexOf(delimiter + ';', start);
  if (
    start < 0 ||
    end < 0 ||
    !/^create (?:or replace )?function /i.test(source.slice(line, start + 9))
  )
    throw new Error('Unexpected definition boundary: ' + signature);
  return source.slice(line, end + delimiter.length + 1);
}

it('preserves exact postal locality validation and wrapper gates in an isolated database', async () => {
  const db = new PGlite({ extensions: { unaccent } });
  try {
    await db.exec(fixture('verified_postal_locality_fixture.sql'));
    // This historical migration defines the pure verifier, revokes the public
    // grants and patches a synthetic predecessor. Never execute the wrapper.
    await db.exec(migration('20261230140028_verified_postal_locality.sql'));
    await db.exec(`begin;
do $test$
declare
 proof jsonb:='{"postal_code":"15366","locality":"Neuenhagen bei Berlin","boundary":"DE_12064336","geonames_id":2865716}';
begin
 if has_function_privilege('anon','api_private.verified_postal_locality(text,text,text,jsonb)','execute')
 or has_function_privilege('authenticated','api_private.verified_postal_locality(text,text,text,jsonb)','execute')
 or position('api_private.verified_postal_locality(' in pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure))=0
 then raise exception 'Integration or grants'; end if;
 if api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Street 9, 15366 Neuenhagen bei Berlin',proof) is not true
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Neuenhagen bei Berlin West',proof)
 or api_private.verified_postal_locality('Berlin','15366','Berlin',proof)
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15365','Neuenhagen bei Berlin',proof)
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Neuenhagen bei Berlin',proof-'boundary') is true
 or api_private.verified_postal_locality('Neuenhagen bei Berlin','15366','Neuenhagen bei Berlin',null) is true
 then raise exception 'Locality validation'; end if;
end $test$;
rollback;
`);
    const { rows } = await db.query<{ definition: string }>(
      "select pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure) as definition",
    );
    expect(rows).toHaveLength(1);
    for (const marker of [
      'api_private.verified_postal_locality(',
      'city_link_state_receipt_conflicts',
      'gated_location_private',
      'manual_hold',
      'human_reviewed',
      "category not in ('cruising','toilet')",
    ])
      expect(rows[0].definition).toContain(marker);
  } finally {
    await db.close();
  }
}, 60_000);

it('checks US event receipts against mandatory positive and blocked fixtures without invoking a group or wrapper', async () => {
  const db = new PGlite();
  try {
    await db.exec(fixture('verified_us_event_receipts_fixture.sql'));
    await db.exec(
      exactDefinition(
        migration('20260414250000_venue_data_ops_foundation.sql'),
        'public.haversine_m',
        '$$',
      ),
    );
    const source = migration('20261230081939_geo_source_groups.sql');
    await db.exec(exactDefinition(source, 'api_private.reconcile_us_event_receipts', '$fn$'));
    const revocation =
      'revoke all on function api_private.reconcile_us_event_receipts() from public,anon,authenticated;';
    expect(source).toContain(revocation);
    await db.exec(revocation);
    // The legacy test did not invoke restricted centroid groups. Do not add
    // that operation; the receipt verifier alone is exercised on fake rows.
    const scenarios = [
      ['ready', 'lgbtnetwork'],
      ['ready', 'qcal'],
      ['held', 'lgbtnetwork'],
      ['stale', 'lgbtnetwork'],
      ['raw_mismatch', 'lgbtnetwork'],
      ['normalized_mismatch', 'lgbtnetwork'],
      ['private', 'lgbtnetwork'],
      ['safety', 'lgbtnetwork'],
      ['hidden', 'lgbtnetwork'],
      ['linked', 'lgbtnetwork'],
      ['duplicate', 'lgbtnetwork'],
      ['timezone', 'lgbtnetwork'],
      ['missing_receipt', 'lgbtnetwork'],
      ['multiple_receipts', 'lgbtnetwork'],
      ['human_decision', 'lgbtnetwork'],
      ['polygon', 'qcal'],
      ['pin_mismatch', 'qcal'],
    ] as const;
    for (const [index, [mode, provider]] of scenarios.entries())
      await db.query('select fixture.event($1,$2,$3)', [101 + index, mode, provider]);
    await db.exec('begin');
    try {
      await db.exec(`do $proof$
declare n int; old_events jsonb; old_queue jsonb; afterrow jsonb; before jsonb; rec record; audit jsonb;
begin
 if has_function_privilege('anon','api_private.reconcile_us_event_receipts()','EXECUTE') or has_function_privilege('authenticated','api_private.reconcile_us_event_receipts()','EXECUTE') then raise exception 'Writer ACL';end if;
 if not pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) then raise exception 'Fixture lock';end if;
 select jsonb_object_agg(id::text,to_jsonb(e)) into old_events from public.events e;
 select jsonb_object_agg(id::text,to_jsonb(q)) into old_queue from public.review_queue q;
 n:=api_private.reconcile_us_event_receipts();
 if n<>2 then raise exception 'Expected two actual positive changes, got %',n;end if;
 for rec in select * from public.events loop
  before:=old_events->rec.id::text; afterrow:=to_jsonb(rec);
  if rec.id in (fixture.id(101),fixture.id(102)) then
   if afterrow is distinct from before||jsonb_build_object('city_id',fixture.id(3),'city','Synthetic target','state','New York','latitude',40.75,'longitude',-73.9,'updated_at',rec.updated_at) then raise exception 'Unexpected positive mutation';end if;
   select to_jsonb(q) into strict audit from public.review_queue q where q.entity_id=rec.id and q.review_type='city_link_corrected' and q.details->>'rule'='us_event_postal_v1';
   if audit->>'status'<>'resolved' or (audit->>'resolved_at')::timestamptz<>now()
    or audit#>>'{details,city_id}'<>fixture.id(3)::text or audit#>>'{details,previous_city_id}'<>fixture.id(2)::text
    or not exists(select from public.event_sources s where s.event_id=rec.id and s.id::text=audit#>>'{details,receipt}' and s.payload#>>'{raw,city}'=rec.city and s.payload#>>'{raw,postal}'=rec.postal_code and public.resolve_region_code('US',s.payload#>>'{raw,state}')='US-NY')
    or not exists(select from public.review_queue q where q.id::text=audit#>>'{details,review_id}' and q.entity_id=rec.id and q.status='resolved' and q.details->>'auto_closed'='us_event_postal_v1' and q.details->>'evidence'=audit#>>'{details,evidence}')
    then raise exception 'Missing exact correction receipt';end if;
  elsif afterrow is distinct from before then raise exception 'Negative fixture changed';end if;
 end loop;
 for rec in select * from public.review_queue where review_type='city_link_conflict' and entity_id not in (fixture.id(101),fixture.id(102)) loop
  if to_jsonb(rec) is distinct from old_queue->rec.id::text then raise exception 'Negative review changed';end if;
 end loop;
 if (select count(*) from public.review_queue where review_type='city_link_corrected' and details->>'rule'='us_event_postal_v1')<>2 then raise exception 'Missing/extra audit';end if;
 if api_private.reconcile_us_event_receipts()<>0 then raise exception 'Repeat changes';end if;
 if (select count(*) from public.review_queue where review_type='city_link_corrected' and details->>'rule'='us_event_postal_v1')<>2 then raise exception 'Repeat audit';end if;
end $proof$;`);
    } finally {
      await db.exec('rollback');
    }
  } finally {
    await db.close();
  }
}, 60_000);
