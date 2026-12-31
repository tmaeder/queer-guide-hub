import fs from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
const sql = fs
    .readFileSync(
      new URL(
        '../../../../supabase/ops/city-boundary-receipt-renewal-schedule.sql',
        import.meta.url,
      ),
      'utf8',
    )
    .split('$job$')[1],
  db = new PGlite();
await db.exec(`CREATE SCHEMA vault;CREATE SCHEMA net;
CREATE TABLE vault.decrypted_secrets(name text,decrypted_secret text);
CREATE TABLE public.mock_calls(has_bearer boolean,has_internal boolean,empty_body boolean,endpoint_ok boolean);
CREATE FUNCTION net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) RETURNS bigint LANGUAGE plpgsql AS $$BEGIN INSERT INTO public.mock_calls VALUES(headers->>'Authorization' LIKE 'Bearer %',headers->>'x-internal-secret'='synthetic-test-secret',body='{}'::jsonb,url='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/city-boundary-receipt-renewal');RETURN 1;END$$;`);
const enc = (x) => Buffer.from(JSON.stringify(x)).toString('base64url'),
  p = {
    role: 'anon',
    iss: 'supabase',
    ref: 'xqeacpakadqfxjxjcewc',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
const token = (claims = p) => enc({ alg: 'HS256' }) + '.' + enc(claims) + '.synthetic-signature';
async function check(rows, expected) {
  await db.exec('TRUNCATE vault.decrypted_secrets,public.mock_calls');
  for (const [name, value] of rows)
    await db.query('INSERT INTO vault.decrypted_secrets VALUES($1,$2)', [name, value]);
  await db.query(sql);
  const r = await db.query('SELECT * FROM mock_calls');
  assert.equal(r.rows.length, expected);
  if (expected)
    assert.deepEqual(r.rows[0], {
      has_bearer: true,
      has_internal: true,
      empty_body: true,
      endpoint_ok: true,
    });
}
let n = 0;
const secret = ['internal_invoke_secret', 'synthetic-test-secret'],
  good = ['legacy_anon_key', token()];
for (const [rows, expect] of [
  [[good, secret], 1],
  [[good], 0],
  [[secret], 0],
  [[good, ['internal_invoke_secret', '']], 0],
  [[['legacy_anon_key', 'not-jwt'], secret], 0],
  [[['legacy_anon_key', token({ ...p, role: 'service_role' })], secret], 0],
  [[['legacy_anon_key', token({ ...p, role: 'authenticated' })], secret], 0],
  [[['legacy_anon_key', token({ ...p, ref: 'other' })], secret], 0],
  [[['legacy_anon_key', token({ ...p, exp: 0 })], secret], 0],
  [[['legacy_anon_key', token({ ...p, exp: '9999999999' })], secret], 0],
  [[['service_role_key', token({ ...p, role: 'service_role' })], secret], 0],
]) {
  await check(rows, expect);
  n++;
}
await db.exec('TRUNCATE vault.decrypted_secrets,public.mock_calls');
await db.query('INSERT INTO vault.decrypted_secrets VALUES($1,$2)', ['legacy_anon_key', 'a.a.a']);
await db.query('INSERT INTO vault.decrypted_secrets VALUES($1,$2)', secret);
await assert.rejects(db.query(sql));
assert.equal((await db.query('SELECT count(*) n FROM mock_calls')).rows[0].n, 0);
n++;
console.log(
  'PASS',
  n,
  'disposable local SQL scheduler controls; malformed JWT aborts before HTTP, no real vault or network',
);
await db.close();
