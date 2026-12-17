import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { adminNavSections, getRouteMinRole, resolveItemMinRole } from '../adminNavigation';
import { CONFIGURED_NAVIGATION_COUNTS } from '@/hooks/useAdminNavigationCounts';
import { getContentTypeIds, getContentType } from '../contentTypes';
import { SLUG_SOURCES } from '@/lib/redirects/inventory';

let migration =
  readFileSync('supabase/migrations/99991797087053_admin_navigation_counts.sql', 'utf8') +
  readFileSync('supabase/migrations/99991797087852_admin_navigation_ownership_count.sql', 'utf8');
const countExtension = readFileSync(
  `supabase/migrations/${readdirSync('supabase/migrations').find((name) => name.endsWith('_festival_navigation_counts.sql'))!}`,
  'utf8',
);
const anchor = countExtension.match(/v_anchor text := \$tables\$([\s\S]*?)\$tables\$/)![1];
const replacement = countExtension.match(
  /v_replacement text := \$tables\$([\s\S]*?)\$tables\$/,
)![1];
if (!migration.includes(anchor)) throw new Error('Content count patch does not apply');
migration = migration.replace(anchor, replacement);
const sourceRows = [...migration.matchAll(/\('([^']+)', '([^']+)', '[^']+', ([123])\)/g)];
const backendIds = new Set([
  'all-content',
  ...sourceRows.map((match) => match[1]),
  ...[...migration.matchAll(/jsonb_build_object\('([^']+)'/g)].map((match) => match[1]),
]);

describe('Admin navigation counts', () => {
  it('provides a data source for every menu item', () => {
    for (const section of adminNavSections) {
      for (const item of section.items) {
        expect(
          item.showCount === false ||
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
    // Pipelines & imports folded into the Automation item; the RPC still
    // counts it until its next restatement drops the row.
    const retired = new Set(['pipelines']);
    for (const match of sourceRows.filter((m) => !retired.has(m[1]))) {
      const section = adminNavSections.find((section) =>
        section.items.some((item) => item.id === match[1]),
      );
      if (!section && ['ownership', 'email', 'affiliate'].includes(match[1])) {
        expect(Number(match[3]), match[1]).toBe(rank[getRouteMinRole(`/admin/${match[1]}`)]);
        continue;
      }
      expect(section, match[1]).toBeDefined();
      if (!section) continue;
      const item = section.items.find((item) => item.id === match[1])!;
      expect(Number(match[3]), item.label).toBe(rank[resolveItemMinRole(item, section)]);
    }
  });

  it('keeps aggregate content totals within the same route permission floors', () => {
    const floors = new Map<string, number>();
    for (const match of migration.matchAll(
      /if v_table = any\(array\[([^\]]+)\]\) then\s+v_floor := ([23]);/g,
    )) {
      for (const table of match[1].matchAll(/'([^']+)'/g)) floors.set(table[1], Number(match[2]));
    }
    const rank = { editor: 1, moderator: 2, admin: 3, viewer: 0 };
    for (const id of getContentTypeIds()) {
      const config = getContentType(id);
      if (!config || config.admin?.includeInAllContent === false) continue;
      expect(floors.get(config.tableName) ?? 1, config.tableName).toBe(
        rank[getRouteMinRole(`/admin/content/${id}`)],
      );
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
