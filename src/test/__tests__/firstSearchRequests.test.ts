import { describe, expect, it, vi } from 'vitest';
import {
  FIRST_REQUEST_CASES,
  verifyFirstRequests,
} from '../../../scripts/verify-search-first-requests.mjs';

describe('first-request production search verification', () => {
  it('checks the failing smoke queries first, without warming or retrying', async () => {
    expect(FIRST_REQUEST_CASES.slice(0, 2).map((c) => c.body.query)).toEqual(['gay bar', 'ber']);
    const request = vi
      .fn()
      .mockResolvedValue(Response.json({ code: 'search_unavailable' }, { status: 503 }));
    const report = await verifyFirstRequests(
      'https://example.test',
      request,
      FIRST_REQUEST_CASES.slice(0, 1),
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect(report).toMatchObject({
      retries: 0,
      passed: false,
      results: [{ status: 503, passed: false, error: 'search_unavailable' }],
    });
  });
  it('rejects empty results and an autocomplete scope leak', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ hits: [] }))
      .mockResolvedValueOnce(Response.json({ suggestions: [{ type: 'venue' }] }));
    const report = await verifyFirstRequests('https://example.test', request, [
      FIRST_REQUEST_CASES[0],
      FIRST_REQUEST_CASES[4],
    ]);
    expect(report.passed).toBe(false);
    expect(report.results.map((r) => r.error)).toEqual([
      'Missing nonempty hits',
      'Scoped autocomplete returned another content type',
    ]);
  });
  it('passes bounded successful reads and keeps timings for diagnosis', async () => {
    const request = vi
      .fn()
      .mockResolvedValue(Response.json({ suggestions: [{ type: 'city', title: 'Berlin' }] }));
    const report = await verifyFirstRequests('https://example.test', request, [
      FIRST_REQUEST_CASES[1],
    ]);
    expect(report.passed).toBe(true);
    expect(report.results[0].ms).toBeGreaterThanOrEqual(0);
    expect(request.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
