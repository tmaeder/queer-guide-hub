import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * The startup import graph: the static imports of src/app-bootstrap.tsx plus
 * the first-paint entry src/main.tsx, i.e. what scripts/vite/startup-chunk.ts
 * groups into `app-startup`. Dynamic `import()` is not followed — those are
 * lazy chunks. Shared by the tests that guard what startup may contain.
 */
export const SRC = path.resolve(__dirname, '..');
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

export function startupFiles(): string[] {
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
