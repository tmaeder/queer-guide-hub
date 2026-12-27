import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { organizationContentType } from '../organization';
import { venueContentType } from '../venue';

/**
 * cms_organisation_patch() writes an allowlist and drops every other key
 * without an error, so a registry field missing from it is an edit that reports
 * success and changes nothing (street and house number, 2026-12-27).
 */
const dir = join(__dirname, '../../../../supabase/migrations');
const sql = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(dir, f), 'utf8'))
  .filter((s) => s.includes('cms_organisation_patch('))
  .map((s) => s.replace(/^\s*--.*$/gm, ''));

/** Columns named in any version of the list that ends with `lastColumn`. */
function allowlist(start: string, lastColumn: string): Set<string> {
  const columns = new Set<string>();
  for (const text of sql) {
    for (const m of text.matchAll(/(?:allowed := array\[|\$b\$)('[^\]]*)\]/g)) {
      const names = [...m[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]);
      if (names.includes(start) || names.includes(lastColumn)) names.forEach((n) => columns.add(n));
    }
  }
  return columns;
}

const editable = (config: typeof venueContentType) =>
  config.fields.filter((f) => !f.readOnly && !f.virtual).map((f) => f.name);

describe('organisation save allowlist', () => {
  it.each([
    ['locations', venueContentType, allowlist('accommodation_type', 'review_status')],
    ['organisations', organizationContentType, allowlist('legal_name', 'is_defunct')],
  ])('writes every editable registry field of %s', (_name, config, allowed) => {
    expect(allowed.size).toBeGreaterThan(15);
    expect(editable(config).filter((name) => !allowed.has(name))).toEqual([]);
  });

  it('covers the address parts and closure fields the editor reported as saved', () => {
    const allowed = allowlist('accommodation_type', 'review_status');
    for (const name of [
      ...['street', 'house_number', 'address_extra'],
      ...['closure_status', 'closed_on', 'closed_on_precision', 'closure_source'],
    ]) {
      expect(allowed.has(name)).toBe(true);
    }
  });
});
