export interface AdultAffirmationEnv {
  AGE_AFFIRMATION_SECRET?: string;
}

export const ADULT_COOKIE = 'qg_adult';
const TTL_SECONDS = 365 * 24 * 60 * 60;

function toBase64Url(bytes: Uint8Array): string {
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index += 1) {
    mismatch |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return mismatch === 0;
}

async function signature(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return toBase64Url(new Uint8Array(signed));
}

export async function createAdultAffirmationCookie(
  secret: string,
  now = Date.now(),
): Promise<string> {
  const issuedAt = Math.floor(now / 1000);
  const expiresAt = issuedAt + TTL_SECONDS;
  const payload = `${issuedAt}.${expiresAt}`;
  const sig = await signature(secret, payload);
  return `${ADULT_COOKIE}=${payload}.${sig}; Max-Age=${TTL_SECONDS}; Path=/api; HttpOnly; Secure; SameSite=Lax`;
}

export async function verifyAdultAffirmation(
  request: Request,
  secret: string,
  now = Date.now(),
): Promise<boolean> {
  const cookie = request.headers.get('cookie') ?? '';
  const token = cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${ADULT_COOKIE}=`))
    ?.slice(ADULT_COOKIE.length + 1);
  if (!token) return false;
  const [issuedRaw, expiresRaw, provided] = token.split('.');
  const issuedAt = Number(issuedRaw);
  const expiresAt = Number(expiresRaw);
  const nowSeconds = Math.floor(now / 1000);
  if (!provided || !Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return false;
  if (issuedAt > nowSeconds + 60 || expiresAt <= nowSeconds || expiresAt - issuedAt > TTL_SECONDS)
    return false;
  const expected = await signature(secret, `${issuedAt}.${expiresAt}`);
  return constantTimeEqual(expected, provided);
}

export function privateJson(body: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'private, no-store');
  headers.set('x-robots-tag', 'noindex, noarchive, nosnippet');
  return new Response(JSON.stringify(body), { status, headers });
}
