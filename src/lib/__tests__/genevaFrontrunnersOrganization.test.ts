import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Guards 99991798212130: Geneva Frontrunners moves from venue to organization. */

const MIGRATION = '99991798212130_geneva_frontrunners_venue_to_organization';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const mig = sql.slice(sql.indexOf('do $mig$'), sql.indexOf('end $mig$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe(MIGRATION, () => {
  it('reuses or mints the organization', () => {
    expect(mig).toMatch(/lower\(name\) = 'geneva frontrunners'/);
    expect(mig).toMatch(/public\.org_mint\('Geneva Frontrunners'/);
  });

  it('detaches events but keeps their place and a before-row', () => {
    expect(mig).toMatch(/venue_id = null/);
    expect(mig).toMatch(/venue_name = 'Parc des Bastions'/);
    expect(mig).toMatch(/'nonvenue_link_repair'.*'before', f\.before_row/s);
    expect(mig).not.toMatch(/\b(latitude|longitude|address)\s*=/);
  });

  it('soft-archives the venue reversibly and links it to the org', () => {
    expect(mig).toMatch(/review_status = 'archived'/);
    expect(mig).toMatch(/organization_id = v_org/);
    expect(mig).toMatch(/'status', 'confirmed'/);
    expect(mig).toMatch(/jsonb_build_object\('review_status', v\.review_status, 'seo_indexable', v\.seo_indexable\)/);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
  });

  it('postconditions raise', () => {
    for (const p of ['P1', 'P2', 'P3']) {
      expect(verify).toMatch(new RegExp(`if v_bad <> 0 then raise exception 'geneva_frontrunners ${p}`));
    }
  });
});
