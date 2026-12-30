# Repository cleanup

Approved by the user on 2026-11-29: clean the workspace first, preserving
unfinished work and branch history, then address codebase clutter and performance.

## Scope and order

1. Inventory worktrees, local changes, ignored files, branches, and disk usage.
   Retire only older clean checkouts after preserving their local-only files and
   verifying their commits remain reachable. Keep recent and dirty checkouts.
   Archive loose historical evidence outside the active workspace with a manifest.
2. Simplify repository navigation and prevent new generated clutter. Verify
   dependency/code candidates before removing anything; platform entry points
   and database migrations are not dead code merely because nothing imports them.
3. Measure a production build and its initial dependency graph. Apply focused
   changes supported by measurements, then compare the result and run the relevant
   checks. Preserve existing features and deployment behavior.

## Preservation

- Never reset, stash, or commit unrelated working changes.
- Never delete branches, rewrite history, or squash migrations during cleanup.
- Save recovery data under the private sibling directory
  `../../queer-guide-archive/2026-11-29-cleanup/`.
- Recheck each checkout immediately before retiring it; skip any that changed.
- Keep source, credentials, and non-regenerable local files recoverable.
- Record what moved or was removed, why, and how to restore it.

## Verification

Compare refs and unfinished working files before/after. Confirm remaining
worktrees resolve through Git. Review only cleanup-owned diffs. Run syntax,
lint, type, build, and focused tests appropriate to the final changes, and
report existing failures separately from regressions.
