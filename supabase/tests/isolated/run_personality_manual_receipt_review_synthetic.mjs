import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
const db = await PGlite.create();
const migrations = new URL('../../migrations/', import.meta.url);
const migration = (slug) => {
  const matches = readdirSync(migrations).filter(
    (f) => /^\d{14}_/.test(f) && f.endsWith(`_${slug}.sql`),
  );
  assert.equal(matches.length, 1, 'Expected exactly one migration: ' + slug);
  return readFileSync(new URL(matches[0], migrations), 'utf8');
};
await db.exec(
  readFileSync(new URL('personality_manual_receipt_review_fixture.sql', import.meta.url), 'utf8'),
);
try {
  for (const slug of [
    'personality_manual_receipts',
    'personality_publication_review_request',
    'personality_manual_receipt_review',
  ]) {
    await db.exec('begin;' + migration(slug) + 'commit;');
  }
  const admin = '00000000-0000-4000-8000-000000000001',
    mod = '00000000-0000-4000-8000-000000000002',
    member = '00000000-0000-4000-8000-000000000003',
    reviewer = '00000000-0000-4000-8000-000000000004',
    person = '00000000-0000-4000-8000-000000000011',
    caseId = '00000000-0000-4000-8000-000000000021';
  const q = (s, a = []) => db.query(s, a);
  const j = async (s, a = []) => (await q(s, a)).rows[0].r;
  async function act(actor, fn, { role = 'authenticated', extra = {} } = {}) {
    await db.exec('set role ' + role);
    try {
      await q("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ role, sub: actor, ...extra }),
      ]);
      return await fn();
    } finally {
      await db.exec('reset role;reset request.jwt.claims;');
    }
  }
  let receipt;
  async function reset() {
    await db.exec(
      'delete from public.cms_audit_log; delete from public.entity_review_queue; delete from public.personality_review_queue; delete from public.admin_review_decisions; delete from public.admin_review_cases; delete from public.personalities;',
    );
    await q("insert into public.user_roles values ($1,'admin') on conflict do nothing", [reviewer]);
    await q(
      "insert into public.personalities(id,name,wikidata_qid,description,bio,profession,lgbti_connection,lgbti_details,needs_attention,enrichment_status,is_living,birth_date) values ($1,'Synthetic artist','Q123456','Synthetic description','Synthetic biography','Musician','community_member','Synthetic public disclosure',true,'{\"personhood\":{\"verdict\":\"person\"}}',true,'1980-01-01')",
      [person],
    );
    const saved = await act(admin, () =>
      j("select public.get_personality_manual_receipts($1,'lgbti_connection') r", [person]),
    );
    receipt = (
      await act(admin, () =>
        j(
          "select public.submit_personality_manual_receipt($1,'lgbti_connection',$2,'https://music-foundation.org/synthetic','Synthetic source','en',array['Synthetic statement.'],'identity') r",
          [person, saved.snapshot.fingerprint],
        ),
      )
    ).id;
    await q(
      "insert into public.admin_review_cases(id,active,item,members,fingerprint,family,stage,required_role) select $1,true,to_jsonb(v),jsonb_build_array(to_jsonb(v)),'native-case-fingerprint','record','ready','admin' from public.admin_review_src_personality_publication v where id=$2",
      [caseId, person],
    );
  }
  const get = (rid = receipt, f = 'native-case-fingerprint') =>
    j('select public.get_personality_manual_receipt_review($1,$2,$3) r', [caseId, rid, f]);
  const decision = (
    fp,
    {
      outcome = 'accept_for_promotion',
      reason = 'public_first_person',
      confirmed = true,
      rid = receipt,
    } = {},
  ) =>
    j('select public.decide_personality_manual_receipt_review($1,$2,$3,$4,$5,$6,$7) r', [
      caseId,
      rid,
      'native-case-fingerprint',
      fp,
      outcome,
      reason,
      confirmed,
    ]);
  const observed = () =>
    j(
      "select jsonb_build_object('person',(select to_jsonb(p) from public.personalities p where id=$1),'case',(select to_jsonb(c) from public.admin_review_cases c where id=$2),'receipt',(select to_jsonb(r) from api_private.personality_manual_receipts r where id=$3),'claims',(select count(*) from public.personality_claim_sources),'sources',(select count(*) from public.personality_sources),'queue',(select count(*) from public.entity_review_queue),'personality_queue',(select count(*) from public.personality_review_queue),'native_decisions',(select count(*) from public.admin_review_decisions)) r",
      [person, caseId, receipt],
    );
  const counts = () =>
    j(
      "select jsonb_build_object('decisions',(select count(*) from api_private.personality_manual_receipt_decisions),'audits',(select count(*) from public.cms_audit_log where action='personality_manual_receipt_review_decided')) r",
    );
  let n = 0;
  async function test(name, fn) {
    await reset();
    await fn();
    console.log('PASS', ++n, name);
  }
  const denied =
    /permission denied|unavailable|stale|already decided|explicit|basis cannot support/i;
  await test('independent exact admin decision, no profile/case/receipt/queue/source/claim mutation, exact replay', async () => {
    const before = await observed();
    await act(reviewer, async () => {
      const s = await get();
      assert.equal(s.state, 'awaiting_independent_review');
      assert.equal(s.connection_basis, 'identity');
      assert.equal((await decision(s.review_fingerprint)).already_decided, false);
      assert.equal((await decision(s.review_fingerprint)).already_decided, true);
      const after = await get();
      assert.equal(after.state, 'accept_for_promotion');
      assert.equal(after.decision_current, true);
    });
    assert.deepEqual(await observed(), before);
    assert.deepEqual(await counts(), { decisions: 1, audits: 1 });
    const audit = await j(
      "select metadata r from public.cms_audit_log where action='personality_manual_receipt_review_decided'",
    );
    assert.deepEqual(Object.keys(audit).sort(), [
      'case_id',
      'event',
      'field_name',
      'outcome',
      'receipt_id',
    ]);
  });
  await test('submitter, moderator, member, anonymous, forged, service accounts all denied', async () => {
    for (const [a, opts] of [
      [admin, {}],
      [mod, {}],
      [member, { extra: { app_metadata: { role: 'admin' } } }],
      [null, {}],
      [reviewer, { extra: { is_anonymous: true } }],
      [reviewer, { role: 'service_role', extra: { role: 'authenticated' } }],
      [null, { role: 'anon' }],
    ])
      await act(
        a,
        async () => {
          await assert.rejects(get, denied);
          await assert.rejects(() => decision('a'.repeat(64)), denied);
        },
        opts,
      );
    assert.deepEqual(await counts(), { decisions: 0, audits: 0 });
  });
  await test('role revoked despite old JWT', async () => {
    const snap = await act(reviewer, get);
    await q("delete from public.user_roles where user_id=$1 and role='admin'", [reviewer]);
    await act(reviewer, async () => {
      await assert.rejects(() => decision(snap.review_fingerprint), denied);
    });
  });
  await test('deleted submitter identity denied', async () => {
    await q('update api_private.personality_manual_receipts set submitted_by=null where id=$1', [
      receipt,
    ]);
    await act(reviewer, () => assert.rejects(get, denied));
  });
  await test('receipt state rejected denied', async () => {
    await q("update api_private.personality_manual_receipts set state='rejected' where id=$1", [
      receipt,
    ]);
    await act(reviewer, () => assert.rejects(get, denied));
  });
  await test('mismatched case and missing receipt', async () => {
    await act(reviewer, async () => {
      await assert.rejects(() => get(receipt, 'stale'), denied);
      await assert.rejects(() => get('00000000-0000-4000-8000-000000000099'), denied);
    });
  });
  await test('inactive case, wrong case family and research stage all denied', async () => {
    for (const [mutation, restore] of [
      ['active=false', 'active=true'],
      ["family='venue'", "family='record'"],
      ["stage='research'", "stage='ready'"],
      ["required_role='moderator'", "required_role='admin'"],
      ["members='[]'::jsonb", 'members=jsonb_build_array(item)'],
    ]) {
      await q('update public.admin_review_cases set ' + mutation);
      await act(reviewer, () => assert.rejects(get, denied));
      await q('update public.admin_review_cases set ' + restore);
    }
  });
  await test('native source changed, still cached case denied', async () => {
    await q('update public.personalities set needs_attention=false where id=$1', [person]);
    await act(reviewer, () => assert.rejects(get, denied));
  });
  await test('routine case refresh does not invalidate or advance substantive case version', async () => {
    const snap = await act(reviewer, get);
    await q(
      "update public.admin_review_cases set updated_at=updated_at+interval '1 second',members=members,item=item",
    );
    const later = await act(reviewer, get);
    assert.equal(later.case_version, snap.case_version);
    assert.equal(later.review_fingerprint, snap.review_fingerprint);
    await act(reviewer, () => decision(snap.review_fingerprint));
    await q("update public.admin_review_cases set updated_at=updated_at+interval '1 second'");
    assert.equal((await act(reviewer, get)).decision_current, true);
  });
  await test('active case ABA invalidates prior selection despite restored fingerprint', async () => {
    const snap = await act(reviewer, get);
    await q('update public.admin_review_cases set active=false');
    await q('update public.admin_review_cases set active=true');
    await act(reviewer, () => assert.rejects(() => decision(snap.review_fingerprint), denied));
    assert.notEqual((await act(reviewer, get)).case_version, snap.case_version);
  });
  await test('member/evidence case ABA invalidates exact selection', async () => {
    const snap = await act(reviewer, get);
    await q("update public.admin_review_cases set fingerprint='other',members='[]'::jsonb");
    await q(
      "update public.admin_review_cases set fingerprint='native-case-fingerprint',members=jsonb_build_array(item)",
    );
    await act(reviewer, () => assert.rejects(() => decision(snap.review_fingerprint), denied));
  });
  await test('unrelated review case never writes version sidecar', async () => {
    await q(
      "insert into public.admin_review_cases(id,active,item,members,fingerprint,family,stage,required_role) values (gen_random_uuid(),true,'{\"queue_type\":\"general-review\"}'::jsonb,'[]'::jsonb,'other','record','ready','admin')",
    );
    await q(
      "update public.admin_review_cases set stage='research' where review_queue_type='general-review'",
    );
    assert.equal(
      await j('select count(*)::int r from api_private.personality_receipt_review_case_versions'),
      1,
    );
  });
  await test('minor, unknown age, inconsistent living status held', async () => {
    for (const change of [
      'birth_date=null',
      "birth_date=current_date-interval '17 years'",
      'is_living=null',
      'is_living=false,death_date=null',
    ]) {
      await reset();
      await q('update public.personalities set ' + change + ' where id=$1', [person]);
      await act(reviewer, () => assert.rejects(get, denied));
    }
  });
  await test('original receipt stale after relevant field A→B→A', async () => {
    const snap = await act(reviewer, get);
    await q("update public.personalities set profession='Composer' where id=$1", [person]);
    await q("update public.personalities set profession='Musician' where id=$1", [person]);
    await act(reviewer, () => assert.rejects(() => decision(snap.review_fingerprint), denied));
  });
  await test('saved image metadata changed after snapshot, exact publication fingerprint stale', async () => {
    const snap = await act(reviewer, get);
    await q("update public.personalities set image_status='verified' where id=$1", [person]);
    await act(reviewer, () => assert.rejects(() => decision(snap.review_fingerprint), denied));
  });
  await test('unknown/nonperson/adult/sanctions/wikidata unresolved statuses fail closed', async () => {
    for (const [mutation, restore] of [
      ["enrichment_status='{}'", 'enrichment_status=\'{"personhood":{"verdict":"person"}}\''],
      ['is_adult=true', 'is_adult=false'],
      ["sanctions_status='unknown'", 'sanctions_status=null'],
      ["wikidata_status='unresolved'", "wikidata_status='resolved'"],
    ]) {
      await q('update public.personalities set ' + mutation);
      await act(reviewer, () => assert.rejects(get, denied));
      await q('update public.personalities set ' + restore);
    }
  });
  await test('forbidden sensitive reason (profession and historical living) and unchecked acknowledgement', async () => {
    const snap = await act(reviewer, get);
    await act(reviewer, async () => {
      await assert.rejects(
        () => decision(snap.review_fingerprint, { reason: 'official_public_profession' }),
        denied,
      );
      await assert.rejects(
        () => decision(snap.review_fingerprint, { reason: 'authoritative_historical' }),
        denied,
      );
      await assert.rejects(() => decision(snap.review_fingerprint, { confirmed: false }), denied);
    });
  });
  await test('rejection immutable and idempotent', async () => {
    const snap = await act(reviewer, get);
    await act(reviewer, async () => {
      assert.equal(
        (await decision(snap.review_fingerprint, { outcome: 'reject', reason: 'not_public' }))
          .state,
        'reject',
      );
      assert.equal(
        (await decision(snap.review_fingerprint, { outcome: 'reject', reason: 'not_public' }))
          .already_decided,
        true,
      );
      await assert.rejects(() => decision(snap.review_fingerprint), denied);
    });
    assert.deepEqual(await counts(), { decisions: 1, audits: 1 });
  });
  await test('needs changes immutable; no reopening via same receipt', async () => {
    const snap = await act(reviewer, get);
    await act(reviewer, async () => {
      assert.equal(
        (
          await decision(snap.review_fingerprint, {
            outcome: 'needs_changes',
            reason: 'field_mismatch',
          })
        ).state,
        'needs_changes',
      );
      await assert.rejects(() => decision(snap.review_fingerprint), denied);
    });
  });
  await test('audit failure rolls back private sidecar atomically', async () => {
    const snap = await act(reviewer, get);
    await db.exec("select set_config('app.fixture_fail_audit','on',false)");
    try {
      await act(reviewer, () =>
        assert.rejects(() => decision(snap.review_fingerprint), /Synthetic audit failure/),
      );
    } finally {
      await db.exec("select set_config('app.fixture_fail_audit','off',false)");
    }
    assert.deepEqual(await counts(), { decisions: 0, audits: 0 });
  });
  await test('native historical rejection/decided marker not reopened', async () => {
    await q("insert into public.admin_review_decisions values ('review-case',$1,'reject')", [
      caseId,
    ]);
    await act(reviewer, () => assert.rejects(get, denied));
  });
  await test('receipt content fingerprint alteration denied', async () => {
    await q(
      "update api_private.personality_manual_receipts set source_title='Altered source untrusted' where id=$1",
      [receipt],
    );
    await act(reviewer, () => assert.rejects(get, denied));
  });
  await test('direct decisions table and helper unavailable even to admin and service', async () => {
    for (const role of ['authenticated', 'service_role', 'anon'])
      await act(
        reviewer,
        async () => {
          await assert.rejects(
            () => q('select * from api_private.personality_manual_receipt_decisions'),
            denied,
          );
          await assert.rejects(
            () =>
              q(
                "select api_private.personality_manual_receipt_review_context($1,$2,'native-case-fingerprint')",
                [caseId, receipt],
              ),
            denied,
          );
        },
        { role },
      );
  });
  await test('different independent reviewer cannot supersede first decision', async () => {
    const second = '00000000-0000-4000-8000-000000000005';
    await q('insert into auth.users values ($1) on conflict do nothing', [second]);
    await q("insert into public.user_roles values ($1,'admin') on conflict do nothing", [second]);
    const snap = await act(reviewer, get);
    await act(reviewer, () => decision(snap.review_fingerprint));
    await act(second, async () => {
      const s = await get();
      assert.equal(s.state, 'accept_for_promotion');
      await assert.rejects(() => decision(s.review_fingerprint), denied);
    });
    assert.deepEqual(await counts(), { decisions: 1, audits: 1 });
  });
  await test('native source role disabled and case safety hold cannot be overridden', async () => {
    await q(
      "update public.admin_review_sources set active=false where queue_key='personality-publication'",
    );
    try {
      await act(reviewer, () => assert.rejects(get, denied));
    } finally {
      await q(
        "update public.admin_review_sources set active=true where queue_key='personality-publication'",
      );
    }
  });
  await test('ordinary exact publication guard remains effective after receipt acceptance', async () => {
    const snap = await act(reviewer, get);
    await act(reviewer, () => decision(snap.review_fingerprint));
    await assert.rejects(
      () => q("update public.personalities set visibility='public' where id=$1", [person]),
      /Publish a personality|current verified evidence/,
    );
    assert.equal((await observed()).person.visibility, 'private');
    assert.equal((await observed()).claims, 0);
  });
  await test('private case version table and sequence not exposed', async () => {
    for (const role of ['authenticated', 'service_role', 'anon'])
      await act(
        reviewer,
        async () => {
          await assert.rejects(
            () => q('select * from api_private.personality_receipt_review_case_versions'),
            denied,
          );
          await assert.rejects(
            () =>
              q(
                "select nextval('api_private.personality_receipt_review_case_version_seq'::regclass)",
              ),
            denied,
          );
        },
        { role },
      );
  });
  await test('current deployed manual receipt stale-snapshot error is PT409', async () => {
    const saved = await act(admin, () =>
      j("select public.get_personality_manual_receipts($1,'lgbti_connection') r", [person]),
    );
    await q("update public.personalities set profession='Composer' where id=$1", [person]);
    await act(admin, () =>
      assert.rejects(
        () =>
          j(
            "select public.submit_personality_manual_receipt($1,'lgbti_connection',$2,'https://music-foundation.org/synthetic','Synthetic source','en',array['Synthetic statement.'],'identity') r",
            [person, saved.snapshot.fingerprint],
          ),
        (error) => error.code === 'PT409',
      ),
    );
  });
  console.log(n + ' synthetic tests passed. No concurrent sessions or live data.');
} finally {
  await db.close();
}
