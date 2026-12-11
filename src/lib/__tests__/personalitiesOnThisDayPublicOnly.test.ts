import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/99991797008925_personalities_on_this_day_public_only.sql',
  'utf8',
).replace(/--[^\n]*/g, '');

describe('personalities_on_this_day returns only public people', () => {
  it('replaces the api_private implementation, not the public wrapper', () => {
    expect(sql).toMatch(/create or replace function api_private\.personalities_on_this_day\(/);
    expect(sql).not.toMatch(/create or replace function public\.personalities_on_this_day\(/);
  });

  it('filters visibility = public in both the birth and the death branch', () => {
    expect(sql).toMatch(/p\.visibility = 'public' and p\.birth_date is not null/);
    expect(sql).toMatch(/p\.visibility = 'public' and p\.death_date is not null/);
  });
});
