#!/usr/bin/env node
/** Read-only local worktree inventory. Does not prune, clean, or change refs. */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (cwd, args) =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    maxBuffer: 32 * 1024 * 1024,
  });

const records = git(repo, ['worktree', 'list', '--porcelain', '-z'])
  .split('\0\0')
  .filter(Boolean)
  .map((record) => {
    const fields = Object.fromEntries(
      record
        .split('\0')
        .filter(Boolean)
        .map((line) => {
          const space = line.indexOf(' ');
          return space < 0 ? [line, true] : [line.slice(0, space), line.slice(space + 1)];
        }),
    );
    const path = fields.worktree;
    if (!existsSync(path)) return { path, branch: fields.branch, status: 'missing' };
    const entries = git(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
      .split('\0')
      .filter(Boolean);
    let changes = 0;
    for (let i = 0; i < entries.length; i++) {
      changes++;
      if (/[RC]/.test(entries[i].slice(0, 2))) i++;
    }
    const dependencies = join(path, 'node_modules');
    let dependencyLink;
    try {
      if (lstatSync(dependencies).isSymbolicLink()) {
        dependencyLink = {
          target: readlinkSync(dependencies),
          exists: existsSync(dependencies),
          resolved: existsSync(dependencies) ? realpathSync(dependencies) : undefined,
        };
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return {
      path,
      branch: fields.branch,
      head: fields.HEAD,
      status: changes ? 'changed' : 'clean',
      changes,
      dependencyLink,
      locked: Boolean(fields.locked),
    };
  });

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(records, null, 2));
} else {
  console.table(
    records.map(({ path, branch, status, changes, dependencyLink }) => ({
      path,
      branch: branch?.replace(/^refs\/heads\//, '') ?? '(detached)',
      status,
      changes: changes ?? '',
      dependencies: dependencyLink ? (dependencyLink.exists ? 'shared link' : 'BROKEN LINK') : '',
    })),
  );
  console.log(
    `${records.length} worktrees. Clean does not mean retired: check branches, local files, shared links, and active use before removing a checkout.`,
  );
}
