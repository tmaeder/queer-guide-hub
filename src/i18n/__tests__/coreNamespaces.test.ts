import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { CORE_EN_KEYS } from '../coreNamespaces';
import { splitEnglish, jsonModule, enRestPreloadTag } from '../../../scripts/vite/en-locale-split';
import en from '../locales/en.json';

/**
 * The startup shell renders before the deferred English chunk arrives, so every
 * key it can name must be covered by CORE_EN_KEYS. This walks the same
 * graph scripts/vite/startup-chunk.ts groups into `app-startup`: the static
 * imports of src/app-bootstrap.tsx plus the first-paint entry src/main.tsx.
 * Dynamic `import()` is not followed — those are lazy chunks, which wait.
 */
const SRC = path.resolve(__dirname, '../..');
const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveImport(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier);
  else return null; // a package, or a virtual module
  if (/\.(tsx?|json)$/.test(base) && existsSync(base)) return base;
  for (const ext of EXTENSIONS) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

// `import x from '…'`, `import '…'`, `export … from '…'` — not `import('…')`.
// `import type` is erased at build time, so it pulls nothing into the chunk.
const STATIC_IMPORT =
  /(?:^|[\n;])\s*(?:import(?!\s+type\b)(?:[\s\S]*?\sfrom)?|export(?!\s+type\b)[^;'"]*?\sfrom)\s*['"]([^'"]+)['"]/g;

function startupFiles(): string[] {
  const roots = ['app-bootstrap.tsx', 'main.tsx'].map((f) => path.join(SRC, f));
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.endsWith('.json')) continue;
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(STATIC_IMPORT)) {
      const target = resolveImport(file, match[1]);
      if (target && !target.includes('/locales/')) queue.push(target);
    }
  }
  return [...seen].filter((f) => !f.endsWith('.json'));
}

function lookup(tree: unknown, key: string): unknown {
  let node = tree;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || !(part in node)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/**
 * Keys named by startup modules that would render raw before `en-strings`
 * arrives. A literal key is covered when a core entry is the key or one of its
 * ancestors. A built key (`'trips.phase.' + x`, `` `trips.${x}` ``) is covered
 * when a core entry is an ancestor of its static prefix. Keys absent from
 * en.json render their inline default either way and are skipped.
 */
function uncoveredStartupKeys(files: string[], core: readonly string[]): Map<string, string> {
  const top = new Set(Object.keys(en));
  const covered = (key: string) =>
    core.some((entry) => key === entry || key.startsWith(entry + '.'));
  const uncovered = new Map<string, string>();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/['"`]([A-Za-z0-9_]+\.[A-Za-z0-9_.]*)/g)) {
      const raw = match[1];
      if (!top.has(raw.split('.')[0])) continue;
      // For a built key this is its static prefix; the same ancestor rule applies.
      const key = raw.replace(/\.+$/, '');
      if (lookup(en, key) === undefined) continue;
      if (covered(key)) continue;
      if (!uncovered.has(key)) uncovered.set(key, path.relative(SRC, file));
    }
  }
  return uncovered;
}

describe('core English namespaces', () => {
  const files = startupFiles();

  it('walks a startup graph of realistic size', () => {
    // Positive control: an empty or truncated walk would pass the check below
    // trivially. The production build groups ~230 source modules here.
    expect(files.length).toBeGreaterThan(150);
    expect(files.some((f) => f.endsWith('components/layout/Header.tsx'))).toBe(true);
    expect(files.some((f) => f.endsWith('components/layout/Footer.tsx'))).toBe(true);
  });

  it('covers every key a startup module names', () => {
    const uncovered = uncoveredStartupKeys(files, CORE_EN_KEYS);
    expect(Object.fromEntries(uncovered)).toEqual({});
  });

  it('notices a key the core list does not cover', () => {
    // Positive control for the check above: dropping the trip bar's keys must
    // fail it, or the scan is not reading what it claims to.
    const without = CORE_EN_KEYS.filter((key) => key !== 'trips.contextBar');
    const uncovered = uncoveredStartupKeys(files, without);
    expect([...uncovered.keys()].some((key) => key.startsWith('trips.contextBar.'))).toBe(true);
  });

  it('defers most of trips and all of settings', () => {
    const { core, rest } = splitEnglish(en as Record<string, unknown>, CORE_EN_KEYS);
    expect(core).not.toHaveProperty('settings');
    expect(JSON.stringify(core.trips).length).toBeLessThan(5_000);
    expect(JSON.stringify(rest.trips).length).toBeGreaterThan(20_000);
  });

  it('no application module imports en.json directly', () => {
    // A direct import would pull the whole file back into whichever chunk holds
    // the importer, undoing the split. Tests may import it; the app may not.
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, name.name);
        if (name.isDirectory()) {
          if (name.name !== '__tests__' && name.name !== 'test') walk(full);
        } else if (/\.(ts|tsx)$/.test(name.name) && !/\.test\.tsx?$/.test(name.name)) {
          if (/from\s+['"][^'"]*locales\/en\.json['"]/.test(readFileSync(full, 'utf8'))) {
            offenders.push(path.relative(SRC, full));
          }
        }
      }
    };
    walk(SRC);
    expect(offenders).toEqual([]);
  });

  it('names only keys that exist', () => {
    expect(splitEnglish(en as Record<string, unknown>, CORE_EN_KEYS).missing).toEqual([]);
  });

  it('keeps most of en.json out of the startup bundle', () => {
    const { core, rest } = splitEnglish(en as Record<string, unknown>, CORE_EN_KEYS);
    const coreBytes = JSON.stringify(core).length;
    const restBytes = JSON.stringify(rest).length;
    // Every top-level namespace is in core, in rest, or (when split) in both.
    expect(new Set([...Object.keys(core), ...Object.keys(rest)])).toEqual(new Set(Object.keys(en)));
    // If the core grows past half of the file the split stops paying for itself.
    expect(coreBytes).toBeLessThan(restBytes);
  });
});

describe('splitEnglish', () => {
  it('partitions by top-level key and reports unknown core names', () => {
    const result = splitEnglish({ a: { x: '1' }, b: 'two', c: {} }, ['a', 'zzz']);
    expect(result.core).toEqual({ a: { x: '1' } });
    expect(result.rest).toEqual({ b: 'two', c: {} });
    expect(result.missing).toEqual(['zzz']);
  });

  it('moves a dotted path alone and leaves the rest of its namespace deferred', () => {
    const en = { t: { bar: { a: '1' }, keep: { b: '2' }, deep: { only: { c: '3' } } }, u: 'x' };
    const result = splitEnglish(en, ['t.bar', 't.deep.only', 't.nope', 'u.x']);
    expect(result.core).toEqual({ t: { bar: { a: '1' }, deep: { only: { c: '3' } } } });
    // The emptied `deep` parent is pruned, not shipped as {}.
    expect(result.rest).toEqual({ t: { keep: { b: '2' } }, u: 'x' });
    expect(result.missing).toEqual(['t.nope', 'u.x']);
    // The input is not mutated.
    expect(en.t.bar).toEqual({ a: '1' });
  });

  it('a split namespace reads whole once rest is merged the way src/i18n/index.ts merges it', async () => {
    const { core, rest } = splitEnglish(en as Record<string, unknown>, CORE_EN_KEYS);
    const i18n = i18next.createInstance();
    await i18n.init({ lng: 'en', resources: { en: { translation: core } } });
    // Before the merge: the startup key reads, a deferred trips key does not.
    expect(i18n.t('trips.phase.label.plan')).toBe(en.trips.phase.label.plan);
    expect(i18n.exists('trips.title')).toBe(false);
    i18n.addResourceBundle('en', 'translation', rest, true, false);
    expect(i18n.t('trips.title')).toBe(en.trips.title);
    expect(i18n.t('trips.phase.label.plan')).toBe(en.trips.phase.label.plan);
    expect(i18n.t('trips.dialog.create.title')).toBe(en.trips.dialog.create.title);
  });

  it('drops a namespace from rest once every key in it is core', () => {
    const result = splitEnglish({ t: { a: '1' } }, ['t.a']);
    expect(result.rest).toEqual({});
  });

  it('emits a module whose default export round-trips', () => {
    const value = { a: { quote: 'it\'s "fine" `here` ${x}', nl: 'line\nbreak' } };
    const literal = /^export default JSON\.parse\(([\s\S]*)\);\n$/.exec(jsonModule(value))?.[1];
    expect(literal).toBeDefined();
    expect(JSON.parse(JSON.parse(literal!))).toEqual(value);
  });
});

describe('enRestPreloadTag', () => {
  it('preloads the en-strings chunk at low priority, CORS-mode so import() reuses it', () => {
    const bundle = {
      'assets/js/app-startup-a.js': {
        type: 'chunk',
        name: 'app-startup',
        fileName: 'assets/js/app-startup-a.js',
      },
      'assets/js/en-strings-b.js': {
        type: 'chunk',
        name: 'en-strings',
        fileName: 'assets/js/en-strings-b.js',
      },
    } as never;
    const tag = enRestPreloadTag(bundle);
    expect(tag).toBe(
      '<link rel="modulepreload" crossorigin href="/assets/js/en-strings-b.js" fetchpriority="low">',
    );
  });

  it('returns null when the chunk is missing, which fails the build', () => {
    expect(enRestPreloadTag({} as never)).toBeNull();
  });
});
