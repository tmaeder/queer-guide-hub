import { describe, it, expect } from 'vitest';
import { EXPLICIT_THRESHOLD, explicitScore } from '../photoCheck';

const p = (Porn: number, Hentai: number, Sexy: number, Neutral = 0, Drawing = 0) => [
  { className: 'Porn', probability: Porn },
  { className: 'Hentai', probability: Hentai },
  { className: 'Sexy', probability: Sexy },
  { className: 'Neutral', probability: Neutral },
  { className: 'Drawing', probability: Drawing },
];

describe('explicitScore', () => {
  it('adds Porn and Hentai', () => {
    expect(explicitScore(p(0.5, 0.3, 0))).toBeCloseTo(0.8);
  });

  it('does not count Sexy: underwear or shirtless is an ordinary profile photo here', () => {
    expect(explicitScore(p(0.05, 0, 0.95))).toBeLessThan(EXPLICIT_THRESHOLD);
  });

  it('warns at the threshold, not below it', () => {
    expect(explicitScore(p(EXPLICIT_THRESHOLD, 0, 0)) >= EXPLICIT_THRESHOLD).toBe(true);
    expect(explicitScore(p(0.4, 0.29, 0.31)) >= EXPLICIT_THRESHOLD).toBe(false);
  });
});
