import { qualityInput, qualityOutput, shouldPauseQuality } from './quality.ts';

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

Deno.test('valid addresses and opaque IDs are not model evidence', () => {
  const input = qualityInput({
    website: 'https://Example.travel/%C3%A4#Program',
    country_id: 'opaque',
    title: 'กรุงเทพ',
  });
  check(Object.keys(input.text).join() === 'title', 'Only editorial text should be included');
  const result = qualityOutput({
    quality_score: 95,
    issues: [{ field: 'website', severity: 'medium', message: 'Redirect suspected' }],
    suggestions: [{ field: 'website', value: 'https://wrong.example' }],
  }, input);
  check(
    result?.issues.length === 0 && result.suggestions.length === 0,
    'Unsupported findings leaked',
  );
});

Deno.test('invalid links and real editorial findings survive independently', () => {
  const input = qualityInput({
    website: 'broken address',
    url: 'javascript:void(0)',
    title: 'Placeholder',
  });
  const result = qualityOutput({
    quality_score: 45,
    issues: [{ field: 'title', severity: 'high', message: 'Placeholder title' }],
    suggestions: [{ field: 'title', value: 'Corrected' }],
  }, input);
  check(result?.issues.map((i) => i.severity).join() === 'medium,high,high', 'Missing issue');
  check(result?.quality_score === 45 && result.suggestions.length === 1, 'Lost score or fix');
});

Deno.test('malformed model responses cannot clear a check', () => {
  for (
    const output of [null, {}, { quality_score: 101, issues: [] }, {
      quality_score: 99,
      issues: [null],
    }]
  ) {
    check(qualityOutput(output, qualityInput({})) === null, 'Invalid quality response');
  }
});
Deno.test('an unknown critical field or an ID-only record cannot silently pass', () => {
  check(
    qualityOutput({
      quality_score: 99,
      issues: [{ field: 'unknown', severity: 'high', message: 'block' }],
    }, qualityInput({ name: 'Event' })) === null,
    'Lost a critical issue',
  );
  check(
    qualityInput({ city_id: 'opaque' }).issues[0]?.severity === 'medium',
    'Missing manual check',
  );
});

Deno.test('NVIDIA throttling keeps the scheduler running while hard failures pause it', () => {
  check(!shouldPauseQuality('rate_limited'), 'A 429 must only requeue the affected record');
  check(!shouldPauseQuality('transient'), 'Temporary outages should retry');
  check(shouldPauseQuality('exhausted'), 'Quota exhaustion must pause checks');
  check(shouldPauseQuality('auth'), 'Invalid credentials must pause checks');
});
