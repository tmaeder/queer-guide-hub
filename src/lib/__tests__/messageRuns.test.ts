import { describe, it, expect } from 'vitest';
import { sameRun } from '../messageRuns';

const msg = (sender: string, at: string, type = 'text') =>
  ({ sender_id: sender, created_at: at, message_type: type }) as Parameters<typeof sameRun>[0];

describe('sameRun', () => {
  it('joins one sender within five minutes', () => {
    expect(sameRun(msg('a', '2026-12-09T10:00:00Z'), msg('a', '2026-12-09T10:05:00Z'))).toBe(true);
  });
  it('breaks on a longer pause, another sender, a system row or a missing neighbour', () => {
    expect(sameRun(msg('a', '2026-12-09T10:00:00Z'), msg('a', '2026-12-09T10:05:01Z'))).toBe(false);
    expect(sameRun(msg('a', '2026-12-09T10:00:00Z'), msg('b', '2026-12-09T10:01:00Z'))).toBe(false);
    expect(
      sameRun(msg('a', '2026-12-09T10:00:00Z'), msg('a', '2026-12-09T10:01:00Z', 'system')),
    ).toBe(false);
    expect(sameRun(undefined, msg('a', '2026-12-09T10:00:00Z'))).toBe(false);
  });
});
