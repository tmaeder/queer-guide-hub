import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, startupFiles } from '@/test/startupGraph';
import { ICON_DEFS } from '../iconDefs';
import { TRANSIT_ICON_PATHS } from '../transitIconPaths';
import { STARTUP_ICONS } from '../startupIcons';
import { iconTable, splitIcons } from '../../../../scripts/vite/icon-split';

/**
 * The startup shell draws icons before the deferred icon chunk arrives
 * (scripts/vite/icon-split.ts), so every icon a startup module can draw must be
 * in STARTUP_ICONS. A module draws an icon through a named import from
 * `@/components/icons` (mapped to its slug by `iconFor('slug', …)`) or by
 * naming the slug in a string (`<TransitIcon name="search">`, config tables).
 */
const DATA_FILES =
  /components\/(icons\/index\.tsx|transit\/(iconDefs|iconKit|siteIconArtwork|transitIconPaths|startupIcons|iconFill)\.ts|transit\/defs\/)/;

function requiredStartupIcons(files: string[]): Map<string, string> {
  const names = new Set(Object.keys(ICON_DEFS));
  const index = readFileSync(path.join(SRC, 'components/icons/index.tsx'), 'utf8');
  const slugOf = new Map(
    [...index.matchAll(/export const (\w+) = iconFor\('([^']+)'/g)].map((m) => [m[1], m[2]]),
  );
  const used = new Map<string, string>();
  const add = (slug: string | undefined, file: string) => {
    if (slug && !used.has(slug)) used.set(slug, path.relative(SRC, file));
  };
  for (const file of files) {
    if (DATA_FILES.test(file)) continue;
    const source = readFileSync(file, 'utf8');
    for (const m of source.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*['"]@\/components\/icons['"]/g,
    )) {
      for (const part of m[1].split(',')) {
        add(
          slugOf.get(
            part
              .trim()
              .replace(/^type\s+/, '')
              .split(/\s+as\s+/)[0],
          ),
          file,
        );
      }
    }
    // Generous on purpose: any string equal to an icon name counts.
    for (const m of source.matchAll(/['"`]([a-z][a-z0-9-]*)['"`]/g)) {
      if (names.has(m[1])) add(m[1], file);
    }
  }
  return used;
}

describe('startup icons', () => {
  const files = startupFiles();
  const required = requiredStartupIcons(files);
  const core = new Set<string>(STARTUP_ICONS);

  it('finds the icons the header draws', () => {
    // Positive control: a scan that reads nothing would pass the check below.
    expect(required.size).toBeGreaterThan(40);
    expect(required.has('search')).toBe(true);
    expect(required.has('chevron-down')).toBe(true);
  });

  it('includes every icon a startup module can draw', () => {
    const missing = [...required].filter(([slug]) => !core.has(slug));
    expect(Object.fromEntries(missing)).toEqual({});
  });

  it('names only icons that exist', () => {
    expect(STARTUP_ICONS.filter((name) => !(name in ICON_DEFS))).toEqual([]);
  });

  it('keeps most of the set out of the startup code', () => {
    expect(STARTUP_ICONS.length).toBeLessThan(Object.keys(ICON_DEFS).length / 2);
  });
});

describe('icon split', () => {
  const table = iconTable(ICON_DEFS, TRANSIT_ICON_PATHS);

  it('carries, for every icon, the path and colour the renderer used to read', () => {
    expect(Object.keys(table).sort()).toEqual(Object.keys(ICON_DEFS).sort());
    for (const [name, [d, hex]] of Object.entries(table)) {
      expect(d, name).toBe(TRANSIT_ICON_PATHS[name as keyof typeof TRANSIT_ICON_PATHS]);
      expect(hex, name).toBe(ICON_DEFS[name as keyof typeof ICON_DEFS].hex);
    }
    // Pride draws its filled bands, so it carries them.
    expect(table.pride[2]).toEqual(ICON_DEFS.pride.f);
    expect(table.search).toHaveLength(2);
  });

  it('partitions the table and reports unknown startup names', () => {
    const split = splitIcons(table, [...STARTUP_ICONS, 'not-an-icon']);
    expect(Object.keys(split.core).length + Object.keys(split.rest).length).toBe(
      Object.keys(table).length,
    );
    expect(split.core.search).toBeDefined();
    expect(split.rest.search).toBeUndefined();
    expect(split.missing).toEqual(['not-an-icon']);
  });
});
