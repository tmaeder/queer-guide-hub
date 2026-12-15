import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATION = '99991797352393_interest_active_sport_families';
const sql = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
// The header quotes the fetish slugs it refuses; assertions read statements only.
const code = sql.replace(/--[^\n]*/g, '');
const statements = code.slice(0, code.indexOf('do $verify$'));

const familyBlock = statements.slice(
  statements.indexOf('insert into _families values'),
  statements.indexOf('insert into interest_terms'),
);
const families = [...familyBlock.matchAll(/\('([a-z0-9-]+)', \d+\)/g)].map((m) => m[1]);

describe('active interest group: sport families', () => {
  it('lists the eight families (positive control)', () => {
    expect(families).toEqual([
      'team-sports',
      'endurance-sports',
      'fitness',
      'yoga',
      'outdoor-activities',
      'aquatic-sports',
      'winter-sports',
      'martial-arts',
    ]);
  });

  it('never makes the urine-play fetish tags an interest', () => {
    expect(statements).not.toMatch(/'water-?sports'/);
  });

  it('moves every retired single sport to a family', () => {
    const retireBlock = statements.slice(
      statements.indexOf('insert into _retire values'),
      statements.indexOf('create temporary table _moves'),
    );
    const pairs = [...retireBlock.matchAll(/\('([a-z-]+)', '([a-z-]+)'\)/g)];
    expect(pairs.map((p) => p[1]).sort()).toEqual([
      'climbing',
      'cycling',
      'hiking',
      'roller-derby',
      'running',
      'sport',
      'swimming',
    ]);
    for (const p of pairs) expect(families).toContain(p[2]);
  });

  it('deletes old picks before inserting, so the 12-pick guard cannot refuse a move', () => {
    const del = statements.indexOf('delete from user_interests');
    const ins = statements.indexOf('insert into user_interests');
    expect(del).toBeGreaterThan(0);
    expect(ins).toBeGreaterThan(del);
  });

  it('retires terms with is_active = false rather than deleting them', () => {
    expect(statements).not.toMatch(/delete from interest_terms/);
    expect(statements).toMatch(/set is_active = false/);
  });
});
