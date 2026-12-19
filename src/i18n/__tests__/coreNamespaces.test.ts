import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE_EN_NAMESPACES } from '../coreNamespaces';
import { splitEnglish, jsonModule, enRestPreloadTag } from '../../../scripts/vite/en-locale-split';
import en from '../locales/en.json';

/**
 * The startup shell renders before the deferred English chunk arrives, so every
 * namespace it can name must be in CORE_EN_NAMESPACES. This walks the same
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

describe('core English namespaces', () => {
  const files = startupFiles();

  it('walks a startup graph of realistic size', () => {
    // Positive control: an empty or truncated walk would pass the check below
    // trivially. The production build groups ~230 source modules here.
    expect(files.length).toBeGreaterThan(150);
    expect(files.some((f) => f.endsWith('components/layout/Header.tsx'))).toBe(true);
    expect(files.some((f) => f.endsWith('components/layout/Footer.tsx'))).toBe(true);
  });

  it('includes every namespace a startup module names', () => {
    const top = new Set(Object.keys(en));
    const core = new Set<string>(CORE_EN_NAMESPACES);
    const missing = new Map<string, string>();
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      // Any string literal shaped like a key: 'ns.x', "ns.x", `ns.${…}`.
      for (const match of source.matchAll(/['"`]([A-Za-z0-9_]+)\.[A-Za-z0-9_$]/g)) {
        const ns = match[1];
        if (top.has(ns) && !core.has(ns) && !missing.has(ns)) {
          missing.set(ns, path.relative(SRC, file));
        }
      }
    }
    expect(Object.fromEntries(missing)).toEqual({});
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

  it('names only namespaces that exist', () => {
    expect(CORE_EN_NAMESPACES.filter((ns) => !(ns in en))).toEqual([]);
  });

  it('keeps most of en.json out of the startup bundle', () => {
    const { core, rest } = splitEnglish(en as Record<string, unknown>, CORE_EN_NAMESPACES);
    const coreBytes = JSON.stringify(core).length;
    const restBytes = JSON.stringify(rest).length;
    expect(Object.keys(core).length + Object.keys(rest).length).toBe(Object.keys(en).length);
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
