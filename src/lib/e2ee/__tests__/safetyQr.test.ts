import { describe, it, expect } from 'vitest';
import { compareSafetyQr, parseSafetyQr, safetyQrPayload } from '../safetyQr';

const NUMBER = Array.from({ length: 12 }, (_, i) => String(10000 + i)).join(' ');

describe('safety-number QR', () => {
  it('round-trips the 60 digits without spaces', () => {
    const payload = safetyQrPayload(NUMBER);
    expect(payload).toMatch(/^qg-sn:1:\d{60}$/);
    expect(parseSafetyQr(payload)).toBe(NUMBER.replace(/\s/g, ''));
  });

  it('matches the same number and rejects a different one', () => {
    const payload = safetyQrPayload(NUMBER);
    expect(compareSafetyQr(payload, NUMBER)).toBe('match');
    const other = NUMBER.replace(/^1/, '9');
    expect(compareSafetyQr(payload, other)).toBe('mismatch');
  });

  it('ignores codes that are not ours, so scanning continues', () => {
    expect(compareSafetyQr('https://queer.guide/', NUMBER)).toBe('invalid');
    expect(compareSafetyQr('qg-sn:1:123', NUMBER)).toBe('invalid');
    expect(compareSafetyQr('qg-sn:2:' + NUMBER.replace(/\s/g, ''), NUMBER)).toBe('invalid');
  });
});
