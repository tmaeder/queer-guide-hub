import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { build, loadConfigFromFile } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

for (const mode of ['production', 'development']) {
  test(`the ${mode} build ${mode === 'production' ? 'removes' : 'retains'} diagnostics statements`, async () => {
    const fixture = mkdtempSync(join(tmpdir(), 'qg-minifier-'));
    try {
      const source = join(fixture, 'entry.js');
      writeFileSync(
        source,
        `function value() {
        console.log('qg-console-sentinel');
        debugger;
        return 'qg-retained-behavior';
      }
      globalThis.__qgFixtureValue = value();`,
      );
      const loaded = await loadConfigFromFile(
        { command: 'build', mode },
        resolve(root, process.env.VITE_CONFIG_UNDER_TEST || 'vite.config.ts'),
      );
      assert.ok(loaded);
      const configured = loaded.config.build;
      const output = configured.rolldownOptions.output;
      const result = await build({
        configFile: false,
        root: fixture,
        publicDir: false,
        logLevel: 'silent',
        mode,
        build: {
          write: false,
          minify: configured.minify,
          target: configured.target,
          rolldownOptions: {
            input: source,
            output: { format: 'es', minify: output.minify, comments: output.comments },
          },
        },
      });
      const chunks = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
      const code = chunks
        .filter((chunk) => chunk.type === 'chunk')
        .map((chunk) => chunk.code)
        .join('\n');
      assert.match(code, /qg-retained-behavior/);
      const context = { console: { log() {} } };
      runInNewContext(code, context);
      assert.equal(context.__qgFixtureValue, 'qg-retained-behavior');
      if (mode === 'production') {
        assert.doesNotMatch(code, /qg-console-sentinel/);
        assert.doesNotMatch(code, /\bdebugger\b/);
      } else {
        assert.match(code, /qg-console-sentinel/);
        assert.match(code, /\bdebugger\b/);
      }
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });
}

for (const module of [
  'src/components/trips/AddToTripDialog.tsx',
  'src/components/trips/CreateTripDialog.tsx',
  'src/components/trips/create/CityCountryAutocomplete.tsx',
  'src/hooks/usePageFetchers.ts',
  'src/components/notifications/SignalPanel.tsx',
  'src/components/audio/AudioMiniBar.tsx',
]) {
  for (const eager of [false, true]) {
    test(`startup boundary ${eager ? 'rejects static' : 'allows dynamic'} import: ${module}`, async () => {
      const fixture = mkdtempSync(join(tmpdir(), 'qg-startup-'));
      try {
        const file = join(fixture, module);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, "export const run = () => 'qg-feature';");
        const entry = join(fixture, 'entry.js');
        writeFileSync(
          entry,
          eager
            ? `import {run} from './${module}'; globalThis.feature = run();`
            : `globalThis.feature = () => import('./${module}');`,
        );
        const loaded = await loadConfigFromFile(
          { command: 'build', mode: 'production' },
          resolve(root, process.env.VITE_CONFIG_UNDER_TEST || 'vite.config.ts'),
        );
        const boundary = loaded.config.plugins
          .flat(Infinity)
          .find((p) => p?.name === 'startup-boundaries');
        assert.ok(boundary);
        const run = () =>
          build({
            configFile: false,
            root: fixture,
            publicDir: false,
            logLevel: 'silent',
            plugins: [boundary],
            build: { write: false, rolldownOptions: { input: entry } },
          });
        if (eager) await assert.rejects(run, /Startup boundary violated/);
        else await run();
      } finally {
        rmSync(fixture, { recursive: true, force: true });
      }
    });
  }
}
