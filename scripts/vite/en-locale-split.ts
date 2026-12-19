import fs from 'node:fs';
import path from 'node:path';
import type { IndexHtmlTransformContext, Plugin } from 'vite';

/**
 * Splits src/i18n/locales/en.json into two virtual modules:
 *
 *   virtual:qg-en-core  the keys in src/i18n/coreNamespaces.ts, imported
 *                       statically by src/i18n/index.ts (lands in app-startup)
 *   virtual:qg-en-rest  everything else, imported dynamically, so Rolldown
 *                       emits it as its own content-hashed chunk
 *
 * Two virtual modules rather than one JSON with named imports: a module that is
 * both imported statically (core) and dynamically (rest) is placed whole in the
 * static chunk, which would put all of en.json back on the startup path.
 *
 * Under Vitest the core module carries every namespace and rest is empty, so
 * the hundreds of component tests that read English strings through the real
 * i18n instance keep seeing all of them synchronously.
 */
export const EN_CORE_ID = 'virtual:qg-en-core';
export const EN_REST_ID = 'virtual:qg-en-rest';
const RESOLVED = '\0';

type Locale = Record<string, unknown>;

/**
 * An entry is a top-level namespace (`'header'`) or a dotted path into one
 * (`'trips.contextBar'`). A path moves only that subtree into core; the rest of
 * its namespace stays deferred and is deep-merged in when `en-strings` arrives
 * (src/i18n/index.ts passes `deep: true` to addResourceBundle). `missing` lists
 * entries that name nothing in en.json.
 */
export function splitEnglish(
  en: Locale,
  core: readonly string[],
): { core: Locale; rest: Locale; missing: string[] } {
  const out = { core: {} as Locale, rest: structuredClone(en) };
  const missing: string[] = [];
  for (const entry of core) {
    const parts = entry.split('.');
    const trail: Locale[] = [out.rest];
    for (const part of parts.slice(0, -1)) {
      const next = trail[trail.length - 1][part];
      if (!isObject(next)) break;
      trail.push(next);
    }
    const leaf = parts[parts.length - 1];
    const parent = trail[trail.length - 1];
    if (trail.length !== parts.length || !(leaf in parent)) {
      missing.push(entry);
      continue;
    }
    let target = out.core;
    for (const part of parts.slice(0, -1)) {
      if (!isObject(target[part])) target[part] = {};
      target = target[part] as Locale;
    }
    target[leaf] = parent[leaf];
    delete parent[leaf];
    // Drop parents the move emptied, so an emptied namespace is not shipped
    // as `{}` in the deferred chunk.
    for (let i = trail.length - 1; i > 0; i--) {
      if (Object.keys(trail[i]).length) break;
      delete trail[i - 1][parts[i - 1]];
    }
  }
  return { ...out, missing };
}

function isObject(value: unknown): value is Locale {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON.parse of a string literal parses faster than an object literal in V8. */
export function jsonModule(value: Locale): string {
  return `export default JSON.parse(${JSON.stringify(JSON.stringify(value))});\n`;
}

/**
 * A low-priority `<link rel="modulepreload">` for the deferred English strings,
 * placed in the document so the download starts with the HTML instead of when
 * the startup code runs (measured: ~4 s later on a throttled phone, and it then
 * held the first route back until ~5.2 s). `fetchpriority="low"` keeps it
 * behind the startup chunks: requesting it at normal priority from the
 * first-paint entry was tried first and delayed the first paint.
 * `modulepreload` (not `prefetch`) so the later `import()` reuses the response:
 * a module fetch is CORS-mode, which a plain prefetch is not.
 */
export function enRestPreloadTag(bundle: IndexHtmlTransformContext['bundle']): string | null {
  for (const output of Object.values(bundle ?? {})) {
    if (output.type === 'chunk' && output.name === 'en-strings') {
      return `<link rel="modulepreload" crossorigin href="/${output.fileName}" fetchpriority="low">`;
    }
  }
  return null;
}

export function enLocaleSplit(options: {
  localePath: string;
  core: readonly string[];
  everythingInCore?: boolean;
}): Plugin {
  const read = (): Locale => JSON.parse(fs.readFileSync(options.localePath, 'utf8')) as Locale;
  return {
    name: 'qg-en-locale-split',
    enforce: 'pre',
    resolveId(id) {
      if (id === EN_CORE_ID || id === EN_REST_ID) return RESOLVED + id;
      return null;
    },
    load(id) {
      if (id !== RESOLVED + EN_CORE_ID && id !== RESOLVED + EN_REST_ID) return null;
      this.addWatchFile(path.resolve(options.localePath));
      const en = read();
      if (options.everythingInCore) {
        return jsonModule(id === RESOLVED + EN_CORE_ID ? en : {});
      }
      const split = splitEnglish(en, options.core);
      if (split.missing.length) {
        this.error(
          `src/i18n/coreNamespaces.ts names keys absent from en.json: ${split.missing.join(', ')}`,
        );
      }
      return jsonModule(id === RESOLVED + EN_CORE_ID ? split.core : split.rest);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html; // dev server: modules load on demand
        const tag = enRestPreloadTag(ctx.bundle);
        if (!tag) {
          throw new Error('en-strings chunk not found: the deferred English preload has no target');
        }
        return html.replace('</head>', `    ${tag}\n  </head>`);
      },
    },
  };
}
