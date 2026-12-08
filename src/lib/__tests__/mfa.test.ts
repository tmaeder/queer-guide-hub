import { describe, expect, it } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { sessionAal, sessionNeedsMfa } from '../mfa';

const b64url = (o: object) =>
  btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = (claims: object) => `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;

function session(aal: string, factors: { status: string }[] = []): Session {
  return {
    access_token: token({ sub: 'u1', aal }),
    user: { id: 'u1', factors },
  } as unknown as Session;
}

describe('sessionNeedsMfa', () => {
  it('reads the aal claim from the access token', () => {
    expect(sessionAal(session('aal2'))).toBe('aal2');
    expect(sessionAal({ access_token: 'garbage' } as Session)).toBeNull();
    expect(sessionAal(null)).toBeNull();
  });

  it('is false without a verified factor', () => {
    expect(sessionNeedsMfa(session('aal1'))).toBe(false);
    expect(sessionNeedsMfa(session('aal1', [{ status: 'unverified' }]))).toBe(false);
  });

  it('is true for an enrolled member on an aal1 session', () => {
    expect(sessionNeedsMfa(session('aal1', [{ status: 'verified' }]))).toBe(true);
  });

  it('is false once the code was entered (aal2)', () => {
    expect(sessionNeedsMfa(session('aal2', [{ status: 'verified' }]))).toBe(false);
  });

  it('asks for the code when the token cannot be read (fails closed)', () => {
    const s = { access_token: 'x', user: { id: 'u1', factors: [{ status: 'verified' }] } };
    expect(sessionNeedsMfa(s as unknown as Session)).toBe(true);
  });

  it('is false when signed out', () => {
    expect(sessionNeedsMfa(null)).toBe(false);
  });
});
