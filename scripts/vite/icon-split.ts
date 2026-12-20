/**
 * Splits the icon set's drawing data into a startup part and a deferred part.
 *
 * `src/components/transit/iconDefs.ts` holds 292 icons with their design
 * metadata (names, groups, usage notes, colour and ink stroke pairs), and the
 * renderer imported it whole, so every page downloaded every icon before its
 * first render. The renderer needs one ink path and one track colour per icon
 * (plus the filled bands of `pride`), so the build serves:
 *
 *   virtual:qg-icons-core   the icons in src/components/transit/startupIcons.ts,
 *                           imported statically by iconRegistry.ts
 *   virtual:qg-icons-rest   every other icon, imported dynamically: its own
 *                           chunk, preloaded at low priority from the HTML
 *
 * Under Vitest the core carries every icon and rest is empty, so component
 * tests draw icons on the first render.
 *
 * The data is passed in by vite.config.ts, so editing an icon needs a
 * dev-server restart. Because the config imports iconDefs.ts and its helpers,
 * their relative imports carry a `.ts` extension, which Vite's native config
 * loader requires.
 */
import type { IndexHtmlTransformContext, Plugin } from 'vite';

export const ICONS_CORE_ID = 'virtual:qg-icons-core';
export const ICONS_REST_ID = 'virtual:qg-icons-rest';
const RESOLVED = '\0';

/** `[inkPath, trackHex]`, plus the filled bands for icons drawn in colour. */
export type IconEntry = [string, string] | [string, string, [string, string, number?][]];
export type IconTable = Record<string, IconEntry>;

/** Icons the renderer draws from their filled bands instead of the ink path. */
const FILLED_RENDER = new Set(['pride']);

export function iconTable(
  defs: Record<string, { hex: string; f?: [string, string, number?][] }>,
  paths: Record<string, string>,
): IconTable {
  const table: IconTable = {};
  for (const [name, def] of Object.entries(defs)) {
    table[name] =
      FILLED_RENDER.has(name) && def.f ? [paths[name], def.hex, def.f] : [paths[name], def.hex];
  }
  return table;
}

export function splitIcons(
  table: IconTable,
  core: readonly string[],
): { core: IconTable; rest: IconTable; missing: string[] } {
  const wanted = new Set(core);
  const out = { core: {} as IconTable, rest: {} as IconTable };
  for (const [name, entry] of Object.entries(table)) {
    (wanted.has(name) ? out.core : out.rest)[name] = entry;
  }
  return { ...out, missing: core.filter((name) => !(name in table)) };
}

function jsonModule(value: unknown): string {
  return `export default JSON.parse(${JSON.stringify(JSON.stringify(value))});\n`;
}

/** Low-priority modulepreload for the deferred icons, as for `en-strings`. */
export function iconsRestPreloadTag(bundle: IndexHtmlTransformContext['bundle']): string | null {
  for (const output of Object.values(bundle ?? {})) {
    if (output.type === 'chunk' && output.name === 'icons-rest') {
      return `<link rel="modulepreload" crossorigin href="/${output.fileName}" fetchpriority="low">`;
    }
  }
  return null;
}

export function iconSplit(options: {
  table: IconTable;
  core: readonly string[];
  everythingInCore?: boolean;
}): Plugin {
  return {
    name: 'qg-icon-split',
    enforce: 'pre',
    resolveId(id) {
      if (id === ICONS_CORE_ID || id === ICONS_REST_ID) return RESOLVED + id;
      return null;
    },
    load(id) {
      if (id !== RESOLVED + ICONS_CORE_ID && id !== RESOLVED + ICONS_REST_ID) return null;
      if (options.everythingInCore) {
        return jsonModule(id === RESOLVED + ICONS_CORE_ID ? options.table : {});
      }
      const split = splitIcons(options.table, options.core);
      if (split.missing.length) {
        this.error(
          `src/components/transit/startupIcons.ts names icons that do not exist: ${split.missing.join(', ')}`,
        );
      }
      return jsonModule(id === RESOLVED + ICONS_CORE_ID ? split.core : split.rest);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const tag = iconsRestPreloadTag(ctx.bundle);
        if (!tag)
          throw new Error('icons-rest chunk not found: the deferred icon preload has no target');
        return html.replace('</head>', `    ${tag}\n  </head>`);
      },
    },
  };
}
