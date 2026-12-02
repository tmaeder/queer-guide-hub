import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(dir).find((f) => /_venue_remerge_mislocated_copies\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '') : '';

describe('venue re-merge of mislocated copies', () => {
  it('exists', () => expect(file).toBeTruthy());
  it('needs the mislocated row’s own source to name the good city', () => {
    expect(sql).toContain("s.payload::text ilike '%' || c.name || '%'");
  });
  it('skips a mislocated row paired with more than one good row', () => {
    expect(sql).toMatch(/group by 1 having count\(\*\) = 1/);
  });
  it('merges through the reversible merge core, keeping the correctly located row', () => {
    expect(sql).toContain('public._venue_merge_core(r.good_id, r.bad_id, null)');
  });
  it('logs the old location of the moved row', () => {
    expect(sql).toContain("'venue_cross_country_remerged', r.prev");
  });
  it('never overrides a human location edit', () => {
    expect(sql).toContain(
      "h.actor_kind = 'human' and h.changed_fields && array['city_id','country_id','latitude','longitude','address']",
    );
  });
});
