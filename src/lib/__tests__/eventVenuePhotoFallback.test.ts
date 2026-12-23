/**
 * Guard for 99991798023709: an event shows its venue's photo only after the
 * event image lane found no artwork, never for a gated, closed, merged,
 * cruising or toilet venue; and logo claims return up to 12 jobs.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/99991798027281_event_venue_photo_fallback.sql'),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const fn = sql.slice(
  sql.indexOf('create or replace function public.run_event_venue_photo_fallback'),
  sql.indexOf('revoke all on function'),
);

describe('event venue photo fallback', () => {
  it('fills only events the image lane tried and found nothing for', () => {
    expect(fn).toContain("join public.event_gap_queue q on q.event_id = e.id and q.lane = 'image'");
    expect(fn).toContain("q.last_outcome = 'no_change'");
    expect(fn).toContain('(e.images is null or cardinality(e.images) = 0)');
  });

  it('never uses a venue that may not carry a photo', () => {
    for (const rule of [
      'v.duplicate_of_id is null',
      'v.closed_at is null',
      'not v.safety_gated',
      "coalesce(v.category, '') not in ('cruising', 'toilet')",
      "v.images[1] ~ '^https://'",
    ]) {
      expect(fn).toContain(rule);
    }
  });

  it('stamps where the picture came from and stays service_role only', () => {
    expect(fn).toContain("'source', 'venue_photo', 'venue_id', c.venue_id");
    expect(sql).toContain(
      'revoke all on function public.run_event_venue_photo_fallback(integer) from public, anon, authenticated',
    );
  });

  it('raises the logo claim cap to 12 in place, exactly once', () => {
    expect(sql).toContain("v_from text := 'limit greatest(1,least(p_limit,4))';");
    expect(sql).toContain("v_to text := 'limit greatest(1,least(p_limit,12))';");
    expect(sql).toMatch(/does not occur exactly once/);
  });
});
