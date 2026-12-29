#!/usr/bin/env node
// Which admin handbook pages may be out of date? See docs/handbook/README.md.
//
// Compares the files a page describes with the fingerprints stored when the
// page was last checked. File fingerprints are git blob ids, so
// `git show <old id>` prints the version the page was written against as long
// as the clone still has it.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HANDBOOK = 'docs/handbook';
const LANGS = ['de', 'en'];

function blobId(content) {
  const body = Buffer.from(content);
  return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');
}

/** label -> fingerprint for every source of a page. Throws if a source is gone or matches nothing. */
export function fingerprint(root, sources) {
  const out = {};
  for (const s of sources) {
    const path = s.file ?? s.json ?? s.dir;
    if (!path || !existsSync(join(root, path))) throw new Error(`source not found: ${path}`);
    if (s.file) {
      out[path] = blobId(readFileSync(join(root, path)));
    } else if (s.json) {
      const json = JSON.parse(readFileSync(join(root, path), 'utf8'));
      const value = s.key.split('.').reduce((o, k) => o?.[k], json);
      if (value === undefined) throw new Error(`source not found: ${path}#${s.key}`);
      out[`${path}#${s.key}`] = blobId(JSON.stringify(value));
    } else {
      const re = new RegExp(s.match);
      let found = 0;
      for (const name of readdirSync(join(root, path)).sort()) {
        if (!name.endsWith('.sql') && !/\.[jt]sx?$/.test(name)) continue;
        const content = readFileSync(join(root, path, name));
        if (!re.test(content.toString('utf8'))) continue;
        out[`${path}/${name}`] = blobId(content);
        found += 1;
      }
      if (!found) throw new Error(`nothing in ${path} matches ${s.match}`);
    }
  }
  return out;
}

export function changes(reviewed, current) {
  const list = [];
  for (const [label, id] of Object.entries(current)) {
    if (!reviewed[label]) list.push({ label, change: 'new' });
    else if (reviewed[label] !== id) list.push({ label, change: 'changed', was: reviewed[label] });
  }
  for (const label of Object.keys(reviewed)) {
    if (!(label in current)) list.push({ label, change: 'gone' });
  }
  return list;
}

/** Problems with the two language versions of a page: one missing, or a different structure. */
export function languageProblems(root, page) {
  const shape = {};
  for (const lang of LANGS) {
    const file = join(root, HANDBOOK, lang, `${page}.md`);
    if (!existsSync(file)) return [`${lang}/${page}.md is missing`];
    const text = readFileSync(file, 'utf8');
    const count = (re) => (text.match(re) ?? []).length;
    shape[lang] = [
      (text.match(/^#+(?= )/gm) ?? []).join(' '),
      count(/^\|/gm),
      count(/^- /gm),
      count(/^\d+\. /gm),
    ].join(' / ');
  }
  return shape.de === shape.en
    ? []
    : [`de and en differ in headings / table rows / bullets / steps: ${shape.de} vs ${shape.en}`];
}

function main() {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const manifest = join(root, HANDBOOK, 'pages.json');
  const pages = JSON.parse(readFileSync(manifest, 'utf8'));
  const [flag, name] = process.argv.slice(2);

  if (flag === '--accept') {
    if (!pages[name]) throw new Error(`unknown page: ${name ?? '(none given)'}`);
    const problems = languageProblems(root, name);
    if (problems.length) throw new Error(problems.join('\n'));
    pages[name].reviewed = fingerprint(root, pages[name].sources);
    writeFileSync(manifest, `${JSON.stringify(pages, null, 2)}\n`);
    console.log(`${name}: fingerprints stored`);
    return;
  }
  if (flag) throw new Error(`unknown option: ${flag}`);

  let open = 0;
  for (const [page, { sources, reviewed }] of Object.entries(pages)) {
    const problems = languageProblems(root, page);
    let changed = [];
    try {
      changed = changes(reviewed, fingerprint(root, sources));
    } catch (err) {
      problems.push(err.message);
    }
    if (!problems.length && !changed.length) {
      console.log(`✓ ${page}`);
      continue;
    }
    open += 1;
    console.log(`✗ ${page}`);
    for (const p of problems) console.log(`    ${p}`);
    for (const c of changed)
      console.log(`    ${c.change}: ${c.label}${c.was ? ` (was ${c.was})` : ''}`);
  }
  if (open) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
