import { describe, expect, it } from 'vitest';
import { firstUrl, shareParams } from '../sharedFiles';

describe('firstUrl', () => {
  it('returns the first http(s) link across values, trimming trailing punctuation', () => {
    expect(firstUrl(null, 'see https://a.com/x), and http://b.com')).toBe('https://a.com/x');
    expect(firstUrl('', undefined, 'http://b.com.')).toBe('http://b.com');
  });
  it('returns null without a link', () => {
    expect(firstUrl('Berlin', 'ftp://nope')).toBeNull();
  });
});

describe('shareParams', () => {
  it('keeps only the share hand-off params', () => {
    expect(shareParams('?url=https%3A%2F%2Fx.com&utm=1')).toBe('?url=https%3A%2F%2Fx.com');
    expect(shareParams('?shared=files&shared2=1')).toBe('?shared=files');
    expect(shareParams('?q=berlin')).toBe('');
  });
});
