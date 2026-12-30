# Full and cached typecheck benchmarks

Measured on 2026-11-29 with Node 24.20.0 and TypeScript 5.9.3. The working tree
at `de087f629`, including its pre-existing unfinished files, was held unchanged
throughout the timing sequence. No concurrent builds or tests were started by
this task during measurement.

| Mode                      | Wall time | Reported peak RSS |
| ------------------------- | --------: | ----------------: |
| Full, run 1               |   57.51 s |          3.07 GiB |
| Full, run 2               |   60.67 s |          2.90 GiB |
| Cached, first project run |   61.23 s |          2.86 GiB |
| Cached, warm run 1        |    4.59 s |          1.31 GiB |
| Cached, warm run 2        |    3.57 s |          1.32 GiB |
| Cached, warm run 3        |    3.58 s |          1.31 GiB |

The full-check median was **59.09 s** and the warm-cache median was **3.58 s**:
about **16.5× faster** for an unchanged project. All six checks passed the same
baseline ratchet with **755 existing diagnostics**, against a baseline of 794.
The baseline was not regenerated. These timings describe local, unchanged-tree
checks; they do not predict every edit, CI environment, or machine.

## Method

Runs were sequential: two full checks, one incremental check with no project
build-state file, then three warm incremental checks. The runner's compiler,
configuration, dependency lockfile, and baseline remained unchanged. Existing
unrelated cache files were preserved. Wall times include the runner and compiler;
peak RSS is the maximum resident set reported by macOS `/usr/bin/time -l` for
each command and its children.

```sh
node scripts/typecheck-ratchet.mjs
node scripts/typecheck-ratchet.mjs --incremental
```

Use `npm run typecheck:fast` for local iteration after its first cached check.
`npm run typecheck` remains the full check used by CI, and baseline updates
still require a full check. The first incremental check costs about as much as
a full run; the benefit comes from subsequent runs.

Raw logs, compiler/cache metadata, and per-run results are retained locally in
the workspace's sibling `queer-guide-archive/2026-11-29-cleanup/typecheck-rerun/`
directory. They include preservation hashes for the unfinished work.

## Next startup optimization

The shared glossary provider previously fetched up to 5,000 vocabulary rows as
soon as the app shell mounted. It now waits until a renderer has non-empty linked
prose. Pages without that content make no vocabulary request, and empty text does
not activate one. Multiple renderers share the same bounded query and 24-hour
cache; fresh cached terms remain immediately available.

Plain prose remains visible during loading or failure. The public vocabulary
view, rollout flag, selected columns, row cap, and retry policy are unchanged.
Behavioral tests count actual calls to a mocked Supabase reader, including a
positive fetch control, later navigation, cache reuse, and failed requests.
This removes unnecessary startup work; it is not a claim about deployed LCP.

## After clearing the TypeScript backlog

The application compiler now reports **zero diagnostics**, with the existing
strict configuration unchanged. The 755 diagnostics in the preserved working
tree were repaired at their source; no TypeScript suppression directives were
added. The checked-in baseline is reduced from 794 to zero.

A sequential measurement before the final fixture refinements produced:

| Mode                                   | Wall time |
| -------------------------------------- | --------: |
| Full check and baseline refresh        |   60.99 s |
| Incremental refresh after source edits |   68.16 s |
| Cached, warm run 1                     |    4.91 s |
| Cached, warm run 2                     |    3.74 s |
| Cached, warm run 3                     |    3.73 s |

The warm-cache median was **3.74 s**, approximately **16.3× faster** than that
full check. All runs reported zero diagnostics. A later final full check also
reported zero; its timing is excluded because isolation checks ran concurrently.

Validation also covered 1,302 tests across 236 affected files, a production build,
and the bundle shape gate. The build emitted 619 JavaScript chunks; its initial
closure was 37 chunks, 1,644 KB raw and 501 KB gzip, effectively unchanged from
the preceding glossary optimization. ESLint reported no errors in the changed
files. These are local checks, not measurements of deployed Core Web Vitals.

Unfinished changes remain outside the cleanup commits. Mixed files were staged
using projected versions of the committed source, with unfinished changes
removed. Supporting test updates that depend on unfinished features remain with
those features. The generated Supabase snapshot was preserved; a small typed
compatibility layer supplies verified deployed columns instead of replacing it.

Raw diagnostics, preservation snapshots, benchmark results, and validation logs
are retained in the sibling archive under
`queer-guide-archive/2026-11-29-cleanup/type-errors/`.
