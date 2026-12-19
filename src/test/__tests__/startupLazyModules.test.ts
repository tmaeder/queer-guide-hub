import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, startupFiles } from '@/test/startupGraph';

/**
 * Code that only runs after a click (or, for message keys, only for a signed-in
 * member) must not be in the startup bundle every visitor downloads before the
 * first render. Each of these was in it until 2026-12-19, reached through the
 * header's search bar, the layout's trip-intent resume, the audio provider and
 * the auth provider. Loading it lazily took ~45 KB (Brotli) off every first load.
 */
const LAZY_ONLY = [
  'components/trips/AddToTripDialog.tsx',
  'components/trips/CreateTripDialog.tsx',
  'components/search/SearchFiltersPanel.tsx',
  'components/ui/calendar.tsx',
  'components/audio/AudioMiniBar.tsx',
  'lib/e2ee/session.ts',
  'lib/e2ee/backupKey.ts',
];

describe('startup bundle', () => {
  const files = new Set(startupFiles().map((f) => path.relative(SRC, f)));

  it('is walked at a realistic size', () => {
    // Positive control: an empty walk would satisfy the check below.
    expect(files.size).toBeGreaterThan(150);
    expect(files.has('components/layout/Header.tsx')).toBe(true);
  });

  it('does not statically import code that loads on demand', () => {
    expect(LAZY_ONLY.filter((f) => files.has(f))).toEqual([]);
  });
});
