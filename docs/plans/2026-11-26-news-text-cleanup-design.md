# News text cleanup

Approved by the user on 2026-11-26, including prevention of future regressions.

Preserve publisher wording, quotations, casing, links' visible labels, and meaningful headings. Deterministically remove markup and identifiable publisher interface clutter; preserve block boundaries. Do not rewrite or summarize article prose, infer missing words, or alter excerpt length limits.

Use a pure shared cleaner in the news display and ingestion sanitizer. Remove standalone boilerplate rather than matching ordinary phrases within reporting. Add regression coverage for real feed patterns, quoted phrases, encoded HTML, Markdown, list boundaries, code residue, and idempotence.

Repair the existing corpus with a bounded cursor scan and a dry run. Snapshot originals before updates, fail closed if the snapshot fails, avoid overwriting concurrently edited text, and preserve null fields. Expose counts and before/after samples; verify a second pass is unchanged. Keep a recurring bounded sweep and publication checks to catch regressions from alternate writers and model-generated output.
