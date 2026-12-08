/**
 * Guards 99991796755517_slow_noop_background_crons.sql.
 * Comment-stripped: the header quotes the slugs asserted here.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991796755517_slow_noop_background_crons.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

describe('slow no-op background crons migration', () => {
  it('sets each schedule in registry and cron, and verifies both', () => {
    for (const [slug, sched] of [
      ['review_queue_hygiene', '1 \\* \\* \\* \\*'],
      ['podcast_deterministic_verdict', '9 \\* \\* \\* \\*'],
      ['search_embeddings_reconcile', '6 \\*/2 \\* \\* \\*'],
      ['venue_thin_page_recompute', '17 \\*/2 \\* \\* \\*'],
      ['hotel_coverage_refresh', '8 \\* \\* \\* \\*'],
      ['refresh_entity_popularity', '23 \\*/2 \\* \\* \\*'],
    ]) {
      expect(sql.match(new RegExp(`'${slug}',\\s+'${sched}'`, 'g'))).toHaveLength(2);
    }
    expect(sql).toMatch(/update public\.admin_automations\s+set schedule = r\.sched/);
    expect(sql).toMatch(/perform cron\.alter_job\(j\.jobid, schedule => r\.sched\)/);
    expect(sql).toMatch(/raise exception 'slow no-op crons: % schedule\(s\) not applied'/);
  });
});
