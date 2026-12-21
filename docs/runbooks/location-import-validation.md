# Content import validation

Normalized location imports repair common UTF-8/Windows-1252 mojibake. QA
names and replacement characters mark staging rows rejected; direct saves
reject the same inputs. Relevance findings and duplicate suggestions are
available to admins in `content_import_findings`.

Page through `public.preview_location_import_cleanup(table, after_id, limit)`
and export the result to CSV. Apply reviewed rows with
`public.apply_location_import_cleanup(table, id, fingerprint, true)`.
Changed rows are skipped. Unrepairable records get a review finding.

For historical event relevance and event or venue merge suggestions, page through
`public.preview_historical_import_findings(table, after_id, limit)`. Use the
`cursor` row for the next page and omit it from the review report. Apply selected
findings with `public.apply_historical_import_findings(table, reviewed_rows, true)`.
The apply rechecks each proposal and records findings for manual review.
