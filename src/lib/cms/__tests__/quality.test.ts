import { beforeEach, expect, it, vi } from 'vitest';
import { qualityPausedMessage, runQuality, type SavedQuality } from '../quality';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke } },
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: vi.fn(),
  untypedRpc: vi.fn(),
}));
const row: SavedQuality = {
  source_table: 'guides',
  source_id: 'guide',
  version: 'saved-version',
  state: 'pending',
  output: null,
  checked_at: null,
  decided_at: null,
};
beforeEach(() => invoke.mockReset());

function fail(status: number, payload: unknown) {
  invoke.mockResolvedValue({
    data: null,
    error: {
      context: new Response(JSON.stringify(payload), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    },
  });
}

it('reports deliberate operator pause while retaining pending saved version', async () => {
  fail(503, { ok: false, error: 'Quality checks paused.' });
  await expect(runQuality(row)).rejects.toThrow(qualityPausedMessage);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith('cms-ai', {
    body: {
      op: 'quality_review',
      content_type: 'guides',
      record_id: 'guide',
      version: 'saved-version',
    },
  });
  expect(row.state).toBe('pending');
  expect(row.output).toBeNull();
});

it('distinguishes stale version from a provider outage', async () => {
  fail(409, { ok: false, error: 'Review changed. Refresh Quality.' });
  await expect(runQuality(row)).rejects.toThrow('Saved quality version changed');
});

it('keeps arbitrary provider details and malformed responses private', async () => {
  fail(503, { ok: false, error: 'private provider credentials or details' });
  await expect(runQuality(row)).rejects.toThrow('Check unavailable. Refresh or retry.');
  invoke.mockResolvedValue({
    data: null,
    error: { context: new Response('<html>', { status: 502 }) },
  });
  await expect(runQuality(row)).rejects.toThrow('Check unavailable. Refresh or retry.');
});

it('does not interpret an arbitrary success body as a paused check', async () => {
  invoke.mockResolvedValue({ data: { ok: false, error: 'Quality checks paused.' }, error: null });
  await expect(runQuality(row)).rejects.toThrow('Check unavailable. Refresh or retry.');
});

it('reuses an existing saved result without invoking provider', async () => {
  const output = { quality_score: 70, issues: [], suggestions: [] };
  await expect(runQuality({ ...row, output })).resolves.toEqual({ output, cached: true });
  expect(invoke).not.toHaveBeenCalled();
});
