import type { Plugin } from 'vite';
import { trimTrailingSlashes } from '../lib/trim-trailing-slashes.mjs';

interface StaticModuleInfo {
  importedIds: readonly string[];
}

type ModuleLookup = (id: string) => StaticModuleInfo | null | undefined;
const normalize = (id: string) => id.replaceAll('\\', '/');

function staticClosure(root: string, lookup: ModuleLookup): Set<string> {
  if (!lookup(root)) throw new Error(`Startup module graph is missing ${root}`);
  const visited = new Set<string>();
  const pending = [root];
  while (pending.length) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    pending.push(...(lookup(id)?.importedIds ?? []));
  }
  return visited;
}

/**
 * Group existing startup code without importing lazy routes or the paint entry.
 *
 * Every first-party module counts, including stylesheets and files outside
 * src/: a startup module left out (functions/_lib/appRoutes.json,
 * Footer.css) was otherwise placed in the app-bootstrap chunk, giving
 * app-startup <-> app-bootstrap a chunk cycle. Any
 * dynamic import that entered that cycle before app-bootstrap (the /admin
 * prefetch in main.tsx) then evaluated app-bootstrap ahead of app-startup, and
 * boot failed on an uninitialized export.
 */
export function startupSourceModules(
  bootstrap: string,
  firstPaint: string,
  lookup: ModuleLookup,
): Set<string> {
  const early = staticClosure(firstPaint, lookup);
  return new Set(
    [...staticClosure(bootstrap, lookup)].filter((id) => {
      const normalized = normalize(id);
      return (
        id !== bootstrap &&
        !early.has(id) &&
        !id.startsWith('\0') &&
        !normalized.includes('/node_modules/') &&
        /\.(?:[cm]?[jt]sx?|json|css)$/.test(normalized)
      );
    }),
  );
}

/** First static import cycle among output chunks, or null. */
export function findChunkCycle(imports: ReadonlyMap<string, readonly string[]>): string[] | null {
  const state = new Map<string, 1 | 2>();
  const visit = (chunk: string, path: string[]): string[] | null => {
    state.set(chunk, 1);
    for (const next of imports.get(chunk) ?? []) {
      if (state.get(next) === 1) return [...path.slice(path.indexOf(next)), next];
      if (!state.has(next)) {
        const found = visit(next, [...path, next]);
        if (found) return found;
      }
    }
    state.set(chunk, 2);
    return null;
  };
  for (const chunk of imports.keys()) {
    if (state.has(chunk)) continue;
    const found = visit(chunk, [chunk]);
    if (found) return found;
  }
  return null;
}

/** Uses the public build graph before Rolldown assigns output chunk groups. */
export function startupChunk(sourceDirectory: string) {
  let modules = new Set<string>();
  const prefix = trimTrailingSlashes(normalize(sourceDirectory)) + '/';
  const plugin: Plugin = {
    name: 'consolidate-startup-source',
    apply: 'build',
    // Discover shared JS while the static document paints. modulepreload
    // fetches without evaluating, preserving main.tsx's boot order and recovery.
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const tags = [];
        for (const chunk of Object.values(bundle ?? {})) {
          if (
            chunk.type !== 'chunk' ||
            !['app-bootstrap', 'app-startup', 'vendor'].includes(chunk.name)
          )
            continue;
          if (html.includes(`href="/${chunk.fileName}"`)) continue;
          tags.push(`<link rel="modulepreload" crossorigin href="/${chunk.fileName}">`);
        }
        return html.replace('</head>', tags.join('\n') + '\n</head>');
      },
    },
    buildStart() {
      modules.clear();
    },
    // A chunk cycle makes evaluation order depend on which dynamic import
    // arrives first, so a page boots or breaks per load (/admin, 2026-12-31).
    generateBundle(_options, bundle) {
      const imports = new Map<string, readonly string[]>();
      for (const c of Object.values(bundle))
        if (c.type === 'chunk') imports.set(c.fileName, c.imports);
      const cycle = findChunkCycle(imports);
      if (cycle) this.error(`Static import cycle between chunks: ${cycle.join(' -> ')}`);
    },
    buildEnd(error) {
      if (error) return;
      const ids = [...this.getModuleIds()];
      const bootstrap = ids.find((id) => normalize(id) === `${prefix}app-bootstrap.tsx`);
      const firstPaint = ids.find((id) => normalize(id) === `${prefix}main.tsx`);
      if (!bootstrap || !firstPaint) this.error('Startup module roots were not found');
      modules = startupSourceModules(bootstrap, firstPaint, (id) => this.getModuleInfo(id));
      if (modules.size === 0) this.error('Startup source group is empty');
    },
  };
  return {
    plugin,
    group: {
      name: 'app-startup',
      priority: 1,
      // The selected set already contains the required source closure. Recursive
      // capture would also absorb assetHeal and pull the app into the paint entry.
      includeDependenciesRecursively: false,
      test: (id: string) => modules.has(id),
    },
  };
}
