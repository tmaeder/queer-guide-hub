import { describe, expect, it } from 'vitest';
import { jsonValue } from '../jsonValue';

describe('jsonValue', () => {
  it('matches the request JSON representation for metadata and dates', () => {
    const input = {
      at: new Date('2026-01-01T00:00:00Z'),
      omitted: undefined,
      nested: [undefined, { ok: true }],
    };
    expect(jsonValue(input)).toEqual({
      at: '2026-01-01T00:00:00.000Z',
      nested: [null, { ok: true }],
    });
    expect(jsonValue(undefined)).toBeUndefined();
    expect(jsonValue(null)).toBeNull();
  });

  it('fails before the request for values JSON cannot transport', () => {
    const cycle: { self?: unknown } = {};
    cycle.self = cycle;
    expect(() => jsonValue(cycle)).toThrow(TypeError);
    expect(() => jsonValue({ value: 1n })).toThrow(TypeError);
  });
});
