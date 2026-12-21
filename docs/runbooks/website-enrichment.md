# First-party website enrichment

Run from `scripts/data-quality/website-enrichment` with Node 22+, `SUPABASE_URL` and a service-role key in the environment.

```sh
npm ci
npm test
node run.mjs --limit 20 --report ./enrichment-preview.json
```

Review the private report before a write-enabled run. Add `--write-suggestions` and use a new report path to queue proposals. Admins can select and approve or reject proposals under **Review type → Website enrichment**. Approval only fills empty fields. City candidates require an unambiguous existing GeoNames-linked city.

The crawler excludes safety-gated records, known third-party listing links, and chain homepages without a property path. It obeys robots.txt, stops on access blocks and rate limits, and follows up to three same-site contact links. Keep reports internal. No scheduled crawl is enabled.
