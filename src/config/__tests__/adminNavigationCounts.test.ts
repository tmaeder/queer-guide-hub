import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { adminNavSections, resolveItemMinRole } from '../adminNavigation';
import { CONFIGURED_NAVIGATION_COUNTS } from '@/hooks/useAdminNavigationCounts';
import { getContentTypeIds, getContentType } from '../contentTypes';
import { SLUG_SOURCES } from '@/lib/redirects/inventory';

const migration = readFileSync(
  'supabase/migrations/99991797075282_admin_navigation_counts.sql',
  'utf8',
);
const sourceRows = [...migration.matchAll(/\('([^']+)', '([^']+)', '[^']+', ([123])\)/g)];
const backendIds = new Set([
  ...sourceRows.map((match) => match[1]),
  ...[...migration.matchAll(/jsonb_build_object\('([^']+)'/g)].map((match) => match[1]),
]);

describe('Admin navigation counts', () => {
  it('provides a data source for every menu item', () => {
    for (const section of adminNavSections) {
      for (const item of section.items) {
        expect(
          item.id === 'overview' ||
            item.id in CONFIGURED_NAVIGATION_COUNTS ||
            backendIds.has(item.id),
          `${item.label} has no count source`,
        ).toBe(true);
      }
    }
  });

  it('keeps backend count access aligned with navigation permissions', () => {
    const rank = { editor: 1, moderator: 2, admin: 3, viewer: 0 };
    for (const match of sourceRows) {
      const section = adminNavSections.find((section) =>
        section.items.some((item) => item.id === match[1]),
      )!;
      const item = section.items.find((item) => item.id === match[1])!;
      expect(Number(match[3]), item.label).toBe(rank[resolveItemMinRole(item, section)]);
    }
  });

  it('counts the actual all-content registry and every stored redirect source', () => {
    const arrays = [...migration.matchAll(/foreach v_table in array array\[([^\]]+)\]/g)];
    const strings = (text: string) =>
      [...text.matchAll(/'([^']+)'/g)].map((match) => match[1]).sort();
    const tables = [
      ...new Set(
        getContentTypeIds()
          .map((id) => getContentType(id))
          .filter((config) => config && config.admin?.includeInAllContent !== false)
          .map((config) => config!.tableName),
      ),
    ].sort();
    expect(strings(arrays[0][1])).toEqual(tables);
    expect(strings(arrays[1][1])).toEqual(
      [
        ...SLUG_SOURCES.map((source) => source.table),
        'redirects',
        'venue_redirects',
        'username_redirects',
      ].sort(),
    );
  });
});
