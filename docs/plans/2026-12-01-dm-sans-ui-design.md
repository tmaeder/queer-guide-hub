# Anton headings, DM Sans UI

Approved after comparing three typography concepts on 2026-12-01.

- Keep Anton for the wordmark, hero, display, and headline roles at weight 400.
- Replace Space Grotesk with DM Sans for body copy, navigation, controls, metadata, and rank-four titles. Preserve existing sizes, spacing, and weights.
- Self-host variable Latin and Latin Extended WOFF2 files, retain swap loading, and preload the Latin UI face. Include the upstream SIL Open Font License.
- Keep existing Space Grotesk files for separate map glyph and image-generation tooling; basemap typography is outside this UI change.
- Keep Anton on two admin page headings and restore their established headline size; the existing typography contract rejects the card-title size used there.
- Verify the typography contract, production build, real font loading, and desktop/mobile layout before and after deployment.
