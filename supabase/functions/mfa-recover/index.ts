import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5';

// Two-factor recovery with a one-time code.
//
// The caller is signed in with a password or passkey (an AAL1 session) and is
// stuck on the code prompt because they lost their authenticator app. A valid,
// unused recovery code removes their authenticator (TOTP) factors through the
// Auth admin API, so their next token is not held at the code prompt.
//
// Checks, in order: a real JWT (the gateway checks the signature, getUser
// checks it is a live user), then mfa_recovery_code_consume, which owns the
// hash compare, the one-time use and the 5-per-hour limit. That function is
// service_role only, so this is the one way to call it.
//
// Plan and threat model: migration 99991796712710_mfa_recovery_codes.sql.

const ALLOWED_ORIGINS = new Set<string>([
  'https://queer.guide',
  'https://www.queer.guide',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:8080',
]);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : '',
  };
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'unauthorized' }, 401);
    const {
      data: { user },
      error: authError,
    } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: 'unauthorized' }, 401);

    let code = '';
    try {
      const body = (await req.json()) as { code?: unknown };
      code = typeof body.code === 'string' ? body.code.slice(0, 64) : '';
    } catch {
      // empty body
    }
    if (!code.trim()) return json({ error: 'code_required' }, 400);

    const { data: result, error: rpcError } = await admin.rpc('mfa_recovery_code_consume', {
      p_user: user.id,
      p_code: code,
    });
    if (rpcError) {
      console.error('mfa-recover consume failed', rpcError.message);
      return json({ error: 'unavailable' }, 503);
    }
    if (result === 'rate_limited') return json({ error: 'rate_limited' }, 429);
    if (result !== 'ok') return json({ error: 'wrong_code' }, 400);

    // The code is spent from here on. Remove every TOTP factor; a failure
    // leaves the member where they were, and they can try another code.
    const { data: listed, error: listError } = await admin.auth.admin.mfa.listFactors({
      userId: user.id,
    });
    if (listError) {
      console.error('mfa-recover listFactors failed', listError.message);
      return json({ error: 'unavailable' }, 503);
    }
    const totp = (listed?.factors ?? []).filter(
      (f: { factor_type?: string }) => f.factor_type === 'totp',
    );
    for (const f of totp) {
      const { error } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: user.id });
      if (error) {
        console.error('mfa-recover deleteFactor failed', error.message);
        return json({ error: 'unavailable' }, 503);
      }
    }

    // The audit record is the ok=true row mfa_recovery_code_consume wrote
    // to mfa_recovery_attempts. Not security_events: its CHECK constraint has
    // no recovery event type, and log_enhanced_security_event swallows the
    // violation, so a call there would record nothing and look like it did.

    return json({ ok: true, removed: totp.length });
  } catch (e) {
    console.error('mfa-recover error', e instanceof Error ? e.message : String(e));
    return json({ error: 'unavailable' }, 503);
  }
});
