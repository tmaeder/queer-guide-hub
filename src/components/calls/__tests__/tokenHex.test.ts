import { describe, expect, it } from 'vitest';
import { tokenHex } from '../callDesignTokens';

const style = (value: string) =>
  ({ getPropertyValue: () => value }) as unknown as CSSStyleDeclaration;

describe('tokenHex', () => {
  it('converts the site HSL tokens to hex', () => {
    expect(tokenHex(style('0 0% 100%'), '--card')).toBe('#ffffff');
    expect(tokenHex(style('0 0% 6.7%'), '--foreground')).toBe('#111111');
    expect(tokenHex(style(' 330 100% 56% '), '--track-pink')).toBe('#ff1f8f');
  });
});
