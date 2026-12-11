import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const strip = (sql: string) => sql.replace(/--[^\n]*/g, '');
const purge = strip(
  readFileSync('supabase/migrations/99991796691347_privacy_retention_purge.sql', 'utf8'),
);
const fix = strip(
  readFileSync('supabase/migrations/99991796931837_checkin_coordinates_nullable.sql', 'utf8'),
);

describe('privacy purge can clear check-in coordinates', () => {
  it('the purge still clears both coordinates', () => {
    expect(purge).toMatch(/update public\.venue_checkins set latitude = null, longitude = null/);
  });

  it('both columns are made nullable, and the migration checks it', () => {
    expect(fix).toMatch(/alter column latitude drop not null/);
    expect(fix).toMatch(/alter column longitude drop not null/);
    expect(fix).toMatch(/and attnotnull\s*\)\s*then\s*raise exception/);
  });
});
