# Public image storage in R2

Approved: migrate public raster images and public image uploads to Cloudflare R2. Keep signed/private files in Supabase. Reuse the image-cdn mirror and authenticated upload-image-r2 function. Copy existing public objects without removing originals or rewriting provenance URLs; verify every copy by HEAD against R2.

New user uploads are namespaced per owner and recorded in a service-only ownership registry so removal and account erasure continue to remove actual R2 bytes. CMS rows use existing source_url for R2 objects. Non-image documents, fonts, SVG brand artwork and private DAM uploads keep their existing storage paths.

Validate ownership checks, upload/delete flows, private-media routing, upload component behavior, Worker and frontend checks, deploy changed functions/Worker/site, then rerun production E2E.

## Validation and delivery

- Public storage inventory: 34,730 image objects, 7,877,596,360 bytes. 34,728 mirrored; two sub-100-byte test fixtures rejected by existing validation. Original objects retained as migration backups.
- Cloudflare automatic format negotiation: sample 320px photo is 26,248 bytes as AVIF versus 43,671 as WebP; repeat request confirmed CF-Cache-Status HIT and Vary: Accept.
- Ownership registry is service-only, RLS enabled, with account erasure removing R2 bytes before auth-user deletion. Production fixtures verified upload, independent upload lifecycles, cross-user denial, owner deletion, account erasure, and anonymous registry denial; synthetic accounts removed.
- New Worker and five changed Edge Functions deployed. Worker tests and Deno checks pass. Frontend tests, lint, build and bundle gate pass; complete CI runs before frontend release.


## Delivery and erasure

- `img-origin.queer.guide` is the native CDN custom domain for `queer-guide-images`, with minimum TLS 1.2. Checked upload transformations use that source; existing public asset and pull-through delivery URLs remain compatible.
- New user uploads use `/resize/<options>/<key>`. The Worker checks current R2 metadata before serving Cloudflare-cached transformed bytes. Browser revalidation can return 304 while the original exists; deletion returns 404 even when the image service retains a transformed copy. Responses vary by Accept and negotiate AVIF/WebP.
- This existence check is deliberate: production testing showed accepted source, prefix and tag purges could leave a warmed resized response available. Visibility must therefore follow R2 state rather than cache-purge propagation. Previously downloaded or independently cached public copies cannot be recalled.
- `CLOUDFLARE_CACHE_PURGE_TOKEN` holds a dedicated token limited to Cache Purge on queer.guide. Existing Cloudflare credentials remain unchanged. Deletion also purges native-origin and Worker URLs, thumbnails and legacy mirror aliases.
- CMS source-only records are supported by applied migration `99991796210140_cms_r2_source_storage`. A null storage path requires an R2 CDN source. Moving public media to a private tier uploads a signed-storage copy and removes public bytes before committing private metadata. Purge preflight failure leaves bytes and metadata unchanged.
- Account erasure retries one rolled-back SQLSTATE 57014 transaction; other failures are not retried. Ownership records remain service-only, and separate uploads of identical images retain independent deletion lifecycles.

## Final verification

51 image/upload/CMS/profile frontend tests, 18 backend lifecycle tests and 21 Worker tests pass. Deno and Pages/functions typechecks pass. Production upload/ownership/account-erasure and CMS private-relocation suites pass with disposable fixtures. AVIF delivery and 304 revalidation were verified, followed by an immediate 404 for the warmed variant after relocation. Test accounts, temporary roles, CMS rows and private objects were removed.

The frontend release follows required CI and the main Pages deployment workflow; the production browser suite covers 18 desktop/mobile, responsive-image, cached-navigation and reduced-motion scenarios.
