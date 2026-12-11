import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { privacyRetentionProblems } from '../../../scripts/lib/privacy-retention.mjs';

const NOW = Date.parse('2026-12-11T06:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86400e3).toISOString();

const healthy = {
  oldest_session_activity: daysAgo(89),
  oldest_security_event: daysAgo(179),
  oldest_access_log: daysAgo(10),
  oldest_cms_audit: null, // empty table
  oldest_import_audit: daysAgo(180.5),
  oldest_signup_funnel_event: daysAgo(90.5),
  oldest_search_query: daysAgo(80),
  checkins_with_old_coordinates: 0,
};

describe('privacy retention health check', () => {
  it('passes when every table is inside its rule (plus one day of slack)', () => {
    expect(privacyRetentionProblems(healthy, NOW)).toEqual([]);
  });

  it('fails when a stalled purge leaves rows past their rule', () => {
    const problems = privacyRetentionProblems(
      { ...healthy, oldest_session_activity: daysAgo(95), oldest_security_event: daysAgo(200) },
      NOW,
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/sign-in sessions kept 95 days \(rule 90\)/);
    expect(problems[1]).toMatch(/security_events kept 200 days \(rule 180\)/);
  });

  it('fails while old check-ins still hold coordinates', () => {
    expect(privacyRetentionProblems({ ...healthy, checkins_with_old_coordinates: 3 }, NOW)).toEqual(
      ['3 check-ins older than 31 days still hold coordinates (rule 30)'],
    );
  });

  it('fails on a missing signal or an unreadable date instead of reading clean', () => {
    const { oldest_access_log: _dropped, ...partial } = healthy;
    expect(privacyRetentionProblems(partial, NOW)).toEqual(['signal oldest_access_log missing']);
    expect(privacyRetentionProblems(null, NOW)).toHaveLength(8);
    expect(
      privacyRetentionProblems({ ...healthy, oldest_access_log: 'not a date' }, NOW),
    ).toHaveLength(1);
  });

  it('is wired into the health script before its final exit', () => {
    const src = readFileSync('scripts/check-pipeline-health.mjs', 'utf8');
    const call = src.indexOf('privacyRetentionProblems(await res.json())');
    expect(call).toBeGreaterThan(0);
    expect(call).toBeLessThan(src.lastIndexOf('process.exit(1)'));
    expect(src.slice(call, src.indexOf('\n}\n', call))).toMatch(/FAILED = true/);
  });
});
