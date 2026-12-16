import { describe, expect, it } from 'vitest';
import { submissionErrorMessage } from '@/hooks/useFlyerScan';

describe('submissionErrorMessage', () => {
  it('names the field a URL check rejected', () => {
    expect(submissionErrorMessage({ message: 'invalid_url:website', code: '22023' })).toContain(
      'website',
    );
  });
  it('keeps the database message and code', () => {
    expect(
      submissionErrorMessage({
        message: 'new row violates row-level security policy',
        code: '42501',
      }),
    ).toBe('new row violates row-level security policy (42501)');
  });
  it('never returns an empty reason', () => {
    expect(submissionErrorMessage({})).toBe('Submission rejected');
  });
});
