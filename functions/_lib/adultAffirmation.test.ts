import { describe, expect, it } from 'vitest';
import {
  ADULT_COOKIE,
  createAdultAffirmationCookie,
  privateJson,
  verifyAdultAffirmation,
} from './adultAffirmation';

const SECRET = 'test-secret-with-enough-entropy';
const NOW = Date.UTC(2026, 9, 3, 12);

function requestWith(setCookie: string): Request {
  return new Request('https://queer.guide/api/profiles/profile/hanky', {
    headers: { cookie: setCookie.split(';')[0] },
  });
}

describe('adult affirmation cookie', () => {
  it('accepts an intact, unexpired signed cookie', async () => {
    const cookie = await createAdultAffirmationCookie(SECRET, NOW);
    expect(cookie).toContain(`${ADULT_COOKIE}=`);
    expect(cookie).toContain('Path=/api');
    await expect(verifyAdultAffirmation(requestWith(cookie), SECRET, NOW + 1_000)).resolves.toBe(
      true,
    );
  });

  it('rejects forged and expired cookies', async () => {
    const cookie = await createAdultAffirmationCookie(SECRET, NOW);
    const [pair, ...attributes] = cookie.split(';');
    const forgedPair = `${pair.slice(0, -1)}${pair.endsWith('x') ? 'y' : 'x'}`;
    const forged = [forgedPair, ...attributes].join(';');
    await expect(verifyAdultAffirmation(requestWith(forged), SECRET, NOW + 1_000)).resolves.toBe(
      false,
    );
    await expect(
      verifyAdultAffirmation(requestWith(cookie), SECRET, NOW + 366 * 24 * 60 * 60 * 1_000),
    ).resolves.toBe(false);
  });

  it('marks sensitive responses private and non-indexable', () => {
    const response = privateJson({ signals: [] });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
  });
});
