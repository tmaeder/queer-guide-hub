import { describe, expect, it } from 'vitest';
import { findChunkCycle, startupSourceModules } from '../../../scripts/vite/startup-chunk';

describe('startup source chunk boundaries', () => {
  it('consolidates shared startup source while retaining the paint and lazy boundaries', () => {
    const graph = new Map([
      ['/app/src/main.tsx', { importedIds: ['/app/src/utils/assetHeal.ts', '/app/src/index.css'] }],
      [
        '/app/src/app-bootstrap.tsx',
        { importedIds: ['/app/src/App.tsx', '/app/src/utils/assetHeal.ts'] },
      ],
      [
        '/app/src/App.tsx',
        {
          importedIds: ['/app/src/hooks/shared.ts', '/app/node_modules/library/src/index.js'],
          dynamicallyImportedIds: ['/app/src/pages/Admin.tsx'],
        },
      ],
      ['/app/src/hooks/shared.ts', { importedIds: ['/app/src/index.css'] }],
      ['/app/src/utils/assetHeal.ts', { importedIds: [] }],
      ['/app/src/pages/Admin.tsx', { importedIds: [] }],
      ['/app/src/index.css', { importedIds: [] }],
      ['/app/node_modules/library/src/index.js', { importedIds: [] }],
    ]);
    expect(
      startupSourceModules('/app/src/app-bootstrap.tsx', '/app/src/main.tsx', (id) =>
        graph.get(id),
      ),
    ).toEqual(new Set(['/app/src/App.tsx', '/app/src/hooks/shared.ts']));
  });

  it('handles static cycles and excludes a dependency shared with the early entry', () => {
    const graph = new Map([
      ['main', { importedIds: ['/src/shared.ts'] }],
      ['bootstrap', { importedIds: ['/src/a.ts'] }],
      ['/src/a.ts', { importedIds: ['/src/b.ts', '/src/shared.ts'] }],
      ['/src/b.ts', { importedIds: ['/src/a.ts'] }],
      ['/src/shared.ts', { importedIds: [] }],
    ]);
    expect(startupSourceModules('bootstrap', 'main', (id) => graph.get(id))).toEqual(
      new Set(['/src/a.ts', '/src/b.ts']),
    );
  });

  it('normalizes Windows paths without changing the module IDs used by the bundler', () => {
    const graph = new Map([
      ['main', { importedIds: [] }],
      ['bootstrap', { importedIds: ['C:\\app\\src\\shared.ts'] }],
      ['C:\\app\\src\\shared.ts', { importedIds: [] }],
    ]);
    expect(startupSourceModules('bootstrap', 'main', (id) => graph.get(id))).toEqual(
      new Set(['C:\\app\\src\\shared.ts']),
    );
  });

  it('keeps first-party startup modules outside src/ out of the bootstrap chunk', () => {
    // functions/_lib/appRoutes.json left out of app-startup landed in app-bootstrap
    // and made the two chunks import each other; /admin then booted blank.
    const graph = new Map([
      ['/app/src/main.tsx', { importedIds: [] }],
      ['/app/src/app-bootstrap.tsx', { importedIds: ['/app/src/lib/label.ts', '\0virtual.js'] }],
      ['/app/src/lib/label.ts', { importedIds: ['/app/functions/_lib/appRoutes.json'] }],
      ['/app/functions/_lib/appRoutes.json', { importedIds: [] }],
      ['\0virtual.js', { importedIds: [] }],
    ]);
    expect(
      startupSourceModules('/app/src/app-bootstrap.tsx', '/app/src/main.tsx', (id) =>
        graph.get(id),
      ),
    ).toEqual(new Set(['/app/src/lib/label.ts', '/app/functions/_lib/appRoutes.json']));
  });

  it('fails closed when a startup root cannot be found', () => {
    expect(() => startupSourceModules('missing', 'main', () => null)).toThrow(
      'Startup module graph is missing',
    );
  });
});

describe('chunk cycle guard', () => {
  it('finds a cycle between output chunks', () => {
    const imports = new Map([
      ['index.js', ['session-data.js']],
      ['session-data.js', ['app-startup.js']],
      ['app-startup.js', ['session-data.js', 'vendor.js']],
      ['vendor.js', []],
    ]);
    expect(findChunkCycle(imports)).toEqual([
      'session-data.js',
      'app-startup.js',
      'session-data.js',
    ]);
  });

  it('accepts an acyclic graph with shared dependencies', () => {
    const imports = new Map([
      ['a.js', ['b.js', 'c.js']],
      ['b.js', ['c.js']],
      ['c.js', []],
    ]);
    expect(findChunkCycle(imports)).toBeNull();
  });
});
