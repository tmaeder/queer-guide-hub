import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Splits src/i18n/locales/en.json into two virtual modules:
 *
 *   virtual:qg-en-core  the namespaces in src/i18n/coreNamespaces.ts, imported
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

export function splitEnglish(
  en: Locale,
  core: readonly string[],
): { core: Locale; rest: Locale; missing: string[] } {
  const wanted = new Set(core);
  const out = { core: {} as Locale, rest: {} as Locale };
  for (const [key, value] of Object.entries(en)) {
    (wanted.has(key) ? out.core : out.rest)[key] = value;
  }
  const missing = core.filter((key) => !(key in en));
  return { ...out, missing };
}

/** JSON.parse of a string literal parses faster than an object literal in V8. */
export function jsonModule(value: Locale): string {
  return `export default JSON.parse(${JSON.stringify(JSON.stringify(value))});\n`;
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
          `src/i18n/coreNamespaces.ts names namespaces absent from en.json: ${split.missing.join(', ')}`,
        );
      }
      return jsonModule(id === RESOLVED + EN_CORE_ID ? split.core : split.rest);
    },
  };
}
