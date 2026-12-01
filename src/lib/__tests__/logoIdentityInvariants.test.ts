import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(dir).find((f) => /_logo_identity_invariants\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '') : '';

describe('logo identity invariants', () => {
  it('exists', () => expect(file).toBeTruthy());
  it('a shared logo is hidden only when websites differ AND names share no word', () => {
    expect(sql).toMatch(/having count\(distinct rd\) > 1\s+and not exists/);
  });
  it('never overrides a human logo edit', () => {
    expect(
      sql.match(/h\.actor_kind = 'human' and h\.changed_fields && array\['logo_url'\]/g)?.length,
    ).toBe(3);
  });
  it('keeps logo_fetched_at so the sweep does not refetch the same mark', () => {
    expect(sql.match(/logo_fetched_at = coalesce\(v\.logo_fetched_at, now\(\)\)/g)?.length).toBe(2);
  });
  it('logs every hide with the old value', () => {
    expect(sql).toContain(
      "'invariant_venue_logo_platform', jsonb_build_object('logo_url', logo_url",
    );
    expect(sql).toContain(
      "'invariant_venue_logo_shared', jsonb_build_object('logo_url', logo_url)",
    );
  });
  it('both rules are measured by the accuracy sampler', () => {
    expect(sql).toContain("('invariant_venue_logo_platform', 'person')");
    expect(sql).toContain("('invariant_venue_logo_shared', 'person')");
  });
  it('chains survive', () => expect(sql).toContain("raise exception 'chain logos were removed'"));
});
