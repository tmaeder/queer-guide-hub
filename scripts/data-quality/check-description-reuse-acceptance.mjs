import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

// Isolated PostgreSQL fixtures only: this runner never connects to production.
const runtime = process.env.REVIEW_PGLITE_MODULE;
const backupPath = process.env.DESCRIPTION_SCAN_BASELINE;
assert.ok(runtime, 'Set REVIEW_PGLITE_MODULE to the isolated pinned PGlite module');
assert.ok(backupPath, 'Set DESCRIPTION_SCAN_BASELINE to the production backup JSON');
const { PGlite } = await import(pathToFileURL(runtime).href);
const baseline = JSON.parse(await readFile(backupPath, 'utf8'));
const migration = await readFile(new URL('../../supabase/migrations/20261118155354_preserve_description_reuse_acceptance.sql', import.meta.url), 'utf8');
const start = migration.indexOf('CREATE OR REPLACE FUNCTION api_private.run_event_quality_scan(');
assert.ok(start > 0, 'Migration must replace exactly the production scanner');
const patched = migration.slice(start).trim();
const scanner = process.env.DESCRIPTION_SCAN_USE_BASELINE === '1' ? baseline.def : patched;
const eventA = '00000000-0000-4000-8000-000000000001';
const eventB = '00000000-0000-4000-8000-000000000002';
const fingerprint = '681d5ca3e4474e1fec667fc10c714eff';
const newFingerprint = '97afd7456be6e087a50135704a3ccbd8';

async function fixture({
  oldEvidence = { fingerprint, cluster_size: 11 },
  evidence = { fingerprint, cluster_size: 12 },
  code = 'DESCRIPTION_REUSED',
  oldCode = code,
  oldEvent = eventA,
  event = eventA,
  severity = 'medium',
  oldSeverity = 'medium',
  detector = 'event-quality-scan',
  status = 'accepted',
} = {}) {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create schema api_private;
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create function public.assert_admin_or_internal() returns void language plpgsql as $$
    begin
      if current_setting('test.allowed',true)='false' then
        raise exception 'fixture authorization denied' using errcode='42501';
      end if;
    end $$;
    create table public.events (
      id uuid primary key, duplicate_of_id uuid, start_date timestamptz,
      end_date timestamptz, updated_at timestamptz, quality_score integer
    );
    create table public.event_quality_current (
      event_id uuid primary key, rubric_version integer,event_scope text,
      completeness_score integer,validity_score integer,linkage_score integer,
      provenance_score integer,media_score integer,freshness_score integer,
      overall_score integer,quality_tier text,issue_codes text[],
      open_issue_codes text[],blocker_codes text[],assessed_at timestamptz,
      input_updated_at timestamptz,details jsonb
    );
    create table public.event_quality_issues (
      id bigint generated always as identity primary key,event_id uuid,
      dimension text,issue_code text,severity text,evidence jsonb,evidence_hash text,
      status text default 'open',detector text default 'event-quality-scan',
      detected_at timestamptz,last_seen_at timestamptz,resolved_at timestamptz,
      reviewed_at timestamptz,reviewed_by uuid,resolution text
    );
    create unique index fixture_open_issue on public.event_quality_issues(event_id,issue_code) where status='open';
    create table public.dedup_review_queue(
      entity_type text,keep_id uuid,drop_id uuid,status text,created_at timestamptz
    );
    create table public.event_quality_description_clusters(refreshed_at timestamptz);
    create table public.event_quality_image_clusters(refreshed_at timestamptz);
    create table public.fixture_findings(event_id uuid,dimension text,issue_code text,severity text,evidence jsonb);
    create function api_private.resolve_obsolete_event_image_issues(integer,text,boolean)
      returns integer language sql as $$select 0$$;
    create function api_private.historical_graph_artwork_scope(uuid)
      returns text language sql as $$select null::text$$;
    create function public.reconcile_historical_graph_artwork(integer,boolean,uuid[])
      returns jsonb language sql as $$select '{"events_examined":1,"skipped":false}'::jsonb$$;
    create function public.event_quality_findings(uuid)
      returns table(dimension text,issue_code text,severity text,evidence jsonb)
      language sql as $$
        select dimension,issue_code,severity,evidence from public.fixture_findings where event_id=$1
      $$;
    create function public.compute_event_quality(uuid) returns jsonb language sql as $$
      select jsonb_build_object(
        'rubric_version',1,'event_scope','current',
        'completeness_score',100,'validity_score',100,'linkage_score',100,
        'provenance_score',100,'media_score',100,'freshness_score',100,
        'overall_score',100,'quality_tier','good',
        'issue_codes',coalesce(jsonb_agg(issue_code),'[]'::jsonb),
        'blocker_codes','[]'::jsonb
      ) from public.fixture_findings where event_id=$1
    $$;
  `);
  for (const id of new Set([oldEvent,event])) {
    await db.query("insert into public.events values($1,null,now()+interval '1 day',null,now(),75)", [id]);
  }
  await db.query(`insert into public.event_quality_issues(
    event_id,dimension,issue_code,severity,evidence,evidence_hash,status,detector,
    detected_at,last_seen_at,reviewed_at,reviewed_by,resolution
  ) values($1,'validity',$2,$3,$4::jsonb,md5($4::jsonb::text),$5,$6,
    '2026-10-28T12:00:00Z','2026-10-28T12:00:00Z','2026-10-28T12:00:00Z',
    '00000000-0000-4000-8000-000000000099','Original reviewed programme')`,
    [oldEvent,oldCode,oldSeverity,JSON.stringify(oldEvidence),status,detector]);
  await db.query("insert into public.fixture_findings values($1,'validity',$2,$3,$4::jsonb)",
    [event,code,severity,JSON.stringify(evidence)]);
  await db.exec(scanner);
  return db;
}

async function scan(db, dryRun = false) {
  return (await db.query("select api_private.run_event_quality_scan(100,'all',$1) result", [dryRun])).rows[0].result;
}
async function openIssues(db) {
  return (await db.query("select * from public.event_quality_issues where status='open'")).rows;
}
async function withFixture(options, fn) {
  const db = await fixture(options);
  try { await fn(db); } finally { await db.close(); }
}

test('only the accepted lookup changes in the complete production scanner', () => {
  const beforeLookup = baseline.def.indexOf("if not exists(select 1 from public.event_quality_issues i where i.event_id=r.id");
  const afterLookup = baseline.def.indexOf('        insert into public.event_quality_issues', beforeLookup);
  assert.ok(beforeLookup > 0 && afterLookup > beforeLookup);
  const newBefore = patched.indexOf("if not exists(select 1 from public.event_quality_issues i where i.event_id=r.id");
  const newAfter = patched.indexOf('        insert into public.event_quality_issues', newBefore);
  const canonical = s => s.trim().replace(/;$/, '');
  assert.equal(canonical(patched.slice(0,newBefore)),canonical(baseline.def.slice(0,beforeLookup)));
  assert.equal(canonical(patched.slice(newAfter)),canonical(baseline.def.slice(afterLookup)));
  assert.match(patched.slice(newBefore,newAfter), /i\.evidence_hash=v_hash/);
  assert.match(patched.slice(newBefore,newAfter), /f\.issue_code='DESCRIPTION_REUSED'/);
  assert.equal((migration.match(/CREATE OR REPLACE FUNCTION/g)||[]).length,1);
  assert.doesNotMatch(migration,/\b(?:grant|revoke|drop|alter)\s/i);
  assert.match(migration,/pg_get_functiondef/);
});

test('same event and text stay accepted when the count changes from 11 to 12', async () => {
  await withFixture({}, async db => {
    const before = (await db.query("select * from public.event_quality_issues where status='accepted'")).rows;
    const result = await scan(db);
    assert.equal(result.assessed,1);
    assert.equal((await openIssues(db)).length,0);
    assert.deepEqual((await db.query("select * from public.event_quality_issues where status='accepted'")).rows,before);
    assert.deepEqual((await db.query('select open_issue_codes from public.event_quality_current')).rows[0].open_issue_codes,[]);
  });
});

for (const [name,options] of [
  ['changed text fingerprint', { evidence: { fingerprint:newFingerprint,cluster_size:12 } }],
  ['new event ID', { event:eventB }],
  ['missing fingerprints', { oldEvidence:{cluster_size:11},evidence:{cluster_size:12} }],
  ['empty fingerprints', { oldEvidence:{fingerprint:'',cluster_size:11},evidence:{fingerprint:'',cluster_size:12} }],
  ['malformed fingerprints', { oldEvidence:{fingerprint:'invalid',cluster_size:11},evidence:{fingerprint:'invalid',cluster_size:12} }],
  ['numeric fingerprints', { oldEvidence:{fingerprint:123,cluster_size:11},evidence:{fingerprint:123,cluster_size:12} }],
  ['changed additional evidence', { evidence:{fingerprint,cluster_size:12,new_source:'changed'} }],
  ['increased severity', { severity:'high' }],
  ['another detector acceptance', { detector:'another-detector' }],
  ['resolved rather than accepted history', { status:'resolved' }],
  ['image reuse count changes', { code:'IMAGE_REUSED' }],
]) {
  test(name+' still opens a review', async () => {
    await withFixture(options, async db => {
      await scan(db);
      assert.equal((await openIssues(db)).length,1);
    });
  });
}

test('unrelated exact-hash acceptance keeps its existing behavior', async () => {
  const evidence={fingerprint,cluster_size:11};
  await withFixture({code:'IMAGE_REUSED',oldEvidence:evidence,evidence}, async db => {
    await scan(db);
    assert.equal((await openIssues(db)).length,0);
  });
});

test('a dry run writes neither findings nor quality snapshots', async () => {
  await withFixture({evidence:{fingerprint:newFingerprint,cluster_size:12}}, async db => {
    const before=(await db.query('select * from public.event_quality_issues')).rows;
    await scan(db,true);
    assert.deepEqual((await db.query('select * from public.event_quality_issues')).rows,before);
    assert.equal((await db.query('select count(*)::int n from public.event_quality_current')).rows[0].n,0);
  });
});

test('the existing authorization guard runs before any mutation', async () => {
  await withFixture({}, async db => {
    await db.exec("set test.allowed='false'");
    await assert.rejects(scan(db),e=>e.code==='42501');
    assert.equal((await openIssues(db)).length,0);
    assert.equal((await db.query('select count(*)::int n from public.event_quality_current')).rows[0].n,0);
  });
});

test('migration snapshot guard permits the exact production baseline', async () => {
  await withFixture({}, async db => {
    await db.exec(baseline.def);
    await db.exec(migration);
    await scan(db);
    assert.equal((await openIssues(db)).length,0);
  });
});

test('migration snapshot guard rejects a concurrently changed definition', async () => {
  await withFixture({}, async db => {
    const before=(await db.query("select pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure) definition")).rows[0].definition;
    await assert.rejects(db.exec(migration),e=>String(e.message).includes('changed since the reviewed production snapshot'));
    const after=(await db.query("select pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure) definition")).rows[0].definition;
    assert.equal(after,before);
  });
});
