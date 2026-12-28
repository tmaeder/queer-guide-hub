import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { changes, fingerprint, languageProblems } from '../../../scripts/handbook.mjs';

let root: string;
const put = (path: string, text: string) => {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
};
const sources = [
  { file: 'a.ts' },
  { json: 'l.json', key: 'x.sos' },
  { dir: 'migrations', match: 'send_sos' },
];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'handbook-'));
  put('a.ts', 'one');
  put('l.json', '{"x":{"sos":{"t":"SOS"}},"y":1}');
  put('migrations/1.sql', 'create function send_sos');
  put('migrations/2.sql', 'unrelated');
});
afterEach(() => rmSync(root, { recursive: true }));

describe('handbook staleness', () => {
  it('reports nothing when only unrelated content changes', () => {
    const before = fingerprint(root, sources);
    put('l.json', '{"x":{"sos":{"t":"SOS"}},"y":2}');
    put('migrations/3.sql', 'also unrelated');
    expect(changes(before, fingerprint(root, sources))).toEqual([]);
  });

  it('reports an edited file, an edited text and a new matching migration', () => {
    const before = fingerprint(root, sources);
    put('a.ts', 'two');
    put('l.json', '{"x":{"sos":{"t":"Help"}},"y":1}');
    put('migrations/3.sql', 'replace send_sos');
    expect(
      changes(before, fingerprint(root, sources)).map((c: { label: string; change: string }) => [
        c.label,
        c.change,
      ]),
    ).toEqual([
      ['a.ts', 'changed'],
      ['l.json#x.sos', 'changed'],
      ['migrations/3.sql', 'new'],
    ]);
  });

  it('fails instead of passing when a source is gone or matches nothing', () => {
    expect(() => fingerprint(root, [{ file: 'missing.ts' }])).toThrow('source not found');
    expect(() => fingerprint(root, [{ dir: 'migrations', match: 'nope' }])).toThrow('nothing in');
    expect(() => fingerprint(root, [{ json: 'l.json', key: 'x.gone' }])).toThrow(
      'source not found',
    );
  });

  it('notices a section that exists in one language only', () => {
    put('docs/handbook/de/p.md', '# A\n\n## B\n');
    put('docs/handbook/en/p.md', '# A\n');
    expect(languageProblems(root, 'p')).toHaveLength(1);
  });
});

describe('the handbook in this repository', () => {
  const pages = JSON.parse(readFileSync('docs/handbook/pages.json', 'utf8'));
  it.each(Object.keys(pages))('%s has matching German and English versions', (page) => {
    expect(languageProblems('.', page)).toEqual([]);
    expect(Object.keys(pages[page].reviewed).length).toBeGreaterThan(0);
  });
});
