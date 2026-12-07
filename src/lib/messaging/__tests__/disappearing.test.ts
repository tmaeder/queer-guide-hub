import { describe, expect, it } from 'vitest';
import { isExpired, msUntilNextExpiry, ttlShort } from '../disappearing';

const at = (ms: number) => new Date(ms).toISOString();

describe('disappearing helpers', () => {
  it('treats a message at or past its expiry as expired', () => {
    expect(isExpired({ expires_at: at(1000) }, 1000)).toBe(true);
    expect(isExpired({ expires_at: at(1001) }, 1000)).toBe(false);
    expect(isExpired({ expires_at: null }, 1000)).toBe(false);
  });

  it('returns the wait until the nearest future expiry, skipping past and unset ones', () => {
    const list = [
      { expires_at: at(500) },
      { expires_at: null },
      { expires_at: at(4000) },
      { expires_at: at(2500) },
    ];
    expect(msUntilNextExpiry(list, 1000)).toBe(1500);
    expect(msUntilNextExpiry([{ expires_at: null }], 1000)).toBeNull();
  });

  it('labels each allowed timer', () => {
    expect([86400, 604800, 7776000].map(ttlShort)).toEqual(['24h', '7d', '90d']);
    expect(ttlShort(null)).toBe('');
  });
});
