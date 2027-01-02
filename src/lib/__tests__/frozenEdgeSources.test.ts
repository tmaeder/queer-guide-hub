import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  FROZEN_SOURCE_BLOBS,
  OSM_FROZEN_SOURCE_BLOBS,
} from '../../../scripts/deploy-supabase-release-guard.mjs';

// The release guard pins these files byte for byte. Any edit, even removing an
// unused export, blocks every migration and edge function release from main,
// and the guard itself only runs after the merge.
describe('edge sources pinned by the release guard', () => {
  it.each([
    ['venue-contact-enrich', FROZEN_SOURCE_BLOBS],
    ['source-osm-venue', OSM_FROZEN_SOURCE_BLOBS],
  ])('%s: every pinned file is unchanged', (_slug, pins) => {
    const entries = Object.entries(pins as Record<string, string>);
    expect(entries.length).toBeGreaterThan(5);
    const changed = entries
      .filter(
        ([path, blob]) =>
          execFileSync('git', ['hash-object', path], { encoding: 'utf8' }).trim() !== blob,
      )
      .map(([path]) => path);
    expect(changed).toEqual([]);
  });
});
