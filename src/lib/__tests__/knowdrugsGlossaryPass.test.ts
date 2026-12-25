import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards the KnowDrugs comparison pass (99991798217735). Text checks against
 * the migration, so this runs without credentials.
 *
 * Properties: every missing substance is created as its own published entry
 * linked to its family page; no ordinary English word becomes a tag name or an
 * approved alias (an approved alias is an auto-tagging rule, so "met" or
 * "shock" would tag unrelated content); no KnowDrugs dose figure is carried.
 */

const sql = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991798217735_knowdrugs_glossary_pass.sql'),
  'utf8',
);
const code = sql
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const newBlock = code.slice(code.indexOf('insert into _new'), code.indexOf('insert into public.unified_tags'));
const aliasBlock = code.slice(code.indexOf('insert into _al'), code.indexOf('insert into tag_aliases'));
const ORDINARY = ['met', 'det', 'dpt', 'ept', 'pce', 'lsa', 'pma', 'pmma', 'dob', 'doc', 'doi', 'dom', 'tranq', 'shock'];

describe('knowdrugs pass', () => {
  it('creates rows published, reviewed and in the substances category', () => {
    expect(code).toMatch(/false, true, 'active', true, true,\s*'reviewed', now\(\), 'complete'/);
    expect(code).toMatch(/c\.slug = 'substances-harm-reduction'/);
  });

  it('creates the adulterants and the missing emergency concept', () => {
    for (const s of ['xylazine', 'levamisole', 'pma', 'pmma', 'gabapentin', 'carfentanil', 'circulatory-shock']) {
      expect(newBlock).toContain(`($q$${s}$q$, `);
    }
  });

  it('never names a row with a bare ordinary word', () => {
    for (const w of ORDINARY) {
      expect(newBlock.toLowerCase()).not.toContain(`$q$, $q$${w}$q$`);
    }
    expect(code).toMatch(/lower\(t\.name\) in \('met','det','dpt','ept','pce','lsa','pma','pmma','dob'\)/);
  });

  it('never approves an ordinary-word alias', () => {
    for (const w of ORDINARY) expect(aliasBlock).not.toContain(`('${w}'`);
  });

  it('carries no dose figures', () => {
    expect(newBlock).not.toMatch(/\d\s?(mg|µg|mcg)\b/i);
  });

  it('links members to their family and checks it', () => {
    expect(code).toMatch(/'broader', 1, 'approved'/);
    expect(code).toMatch(/if v <> 0 then raise exception 'P3 failed/);
  });

  it('only appends to drug-emergency, guarded against a second copy', () => {
    expect(code).toMatch(/set long_description = long_description \|\|/);
    expect(code).toMatch(/not ilike '%Which first aid applies%'/);
  });
});
