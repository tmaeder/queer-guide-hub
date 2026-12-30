// All authority responses and database transports are local fixtures; no network or production writes.
Deno.test('exact 25 official point renewal and fail-closed source/version checks', async () => {
  await import('./renewal-verifier.fixture.mjs');
});
Deno.test('renewal orchestration: nonreplay, source outage, new decision and transaction failure', async () => {
  await import('./renewal-runner.fixture.mjs');
});
Deno.test('default JWT claim restriction, mandatory separate internal secret and empty POST scope', async () => {
  await import('./renewal-auth.fixture.mjs');
});
