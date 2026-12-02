# Preserve detail-page indexing eligibility after rendering

Approved scope: repair confirmed SEO blockers and deploy, retaining private Search Console reports.

Public product pages with missing images or price carry server noindex but lose it after client rendering. Personality detail metadata also omits its row SEO flag. This creates disagreement between sitemap eligibility, initial HTML, and rendered HTML.

Use the existing marketplace eligibility predicate on both server and client, retaining its exported edge interface for current callers. Pass explicit noindex decisions from loaded listings and personality records. Keep existing missing-page handling. Prefer these bounded page fixes over changing global metadata lifecycle behavior, which would affect unrelated routes.

Validate eligible and excluded records, zero-priced products, unknown ratings, missing images/prices, and personality SEO flags. Run existing section crawl/metadata tests and verify deployed server and rendered responses. Search Console measurements and URL inspection details remain only in the private reporting repository.
