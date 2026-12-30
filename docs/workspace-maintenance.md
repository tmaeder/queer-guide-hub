# Workspace maintenance

The local workspace contains the main Git checkout at `repo/`, feature worktrees
at `.worktrees/`, and local tool configuration. Run application commands from
`repo/`. The parent directory itself is not a Git repository.

## Keep routine work contained

- Use `npm ci` and the committed `package-lock.json`. Each independent package
  keeps its own manifest and lockfile; root Knip results need their dependencies
  installed to be complete.
- Use `npm run knip:root` to audit the installed root package independently of
  the extension and Worker installations. Findings still need review; unresolved
  imports are real audit output and must not be silenced as unused dependencies.
- For local iteration, `npm run typecheck:fast` reuses TypeScript's incremental
  state in `.tmp/typecheck/`. It still checks diagnostics against the same
  baseline. `npm run typecheck` and CI retain full checks, and baseline updates
  always require a full run. The local cache can be deleted safely; the first
  cached check after a dependency or compiler change starts fresh.
- Put new feature checkouts in the parent `.worktrees/` directory. Give each an
  explicit branch; retire it when the task finishes, preserving unique commits.
- Put temporary reports, screenshots, and exports in `tmp/` or `outputs/` in the
  checkout. Both are ignored. Keep durable runbooks and designs under `docs/`.
- Run `npm run workspace:audit` (or append `-- --json`) to see worktree changes,
  branches, and shared dependency links. This command does not modify the workspace.
- A clean checkout may contain ignored credentials, deployment state, or evidence.
  Check ignored files separately. Do not use `git clean -fdx` as routine maintenance.
- Before removing a dependency directory, check for symlinks from retained
  checkouts. Deleting a shared dependency target breaks its consumers.
- Avoid unrelated commits or automated bulk fixes in the shared main checkout.

## Recovery from the 2026-11-29 cleanup

Local recovery data lives outside this workspace at
`../../queer-guide-archive/2026-11-29-cleanup/` (relative to this checkout).
It is private local data; do not commit it or upload it. Its manifest includes
absolute original and archived paths.

- `retired-worktrees.json`: original paths, branches, commit IDs, backup refs,
  and local-file archives for retired checkouts.
- `artifact-moves.json`: the old and new paths of historical evidence.
- `package-manager-moves.json`: preserved untracked pnpm files; npm remains the
  repository's existing package manager.
- `unfinished-file-hashes.json`: before-cleanup hashes for changed/untracked files.
- `refs-before.txt` and `main-working-changes.patch`: reference and tracked-change
  recovery snapshots. The patch is evidence, not something to apply blindly.

To restore a retired checkout, use its recorded branch at the recorded path:

```sh
git worktree add /absolute/original/path recorded-branch
```

If that branch has since moved, use the manifest's `backup_ref` with
`git worktree add --detach /absolute/original/path recorded-backup-ref`.
Then inspect and extract its `archive` into that checkout to recover local-only
files. Install dependencies with that checkout's lockfile (`npm ci` for npm).
Shared dependency symlinks were preserved in the archives; restore their targets
or replace them with a local install before running tools.

Historical evidence can be moved back using the corresponding manifest entry.
No branches or migration history were deleted, and dirty/recent worktrees stayed
in place. Detailed pre-cleanup agent notes remain in
[agent history](reference/agent-history-2026-11-29.md); consult dated notes against
current source when resuming old work.
