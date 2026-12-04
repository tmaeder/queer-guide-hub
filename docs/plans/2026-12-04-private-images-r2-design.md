# All image delivery on Cloudflare

Approved: move remaining private image bytes and all image upload routes to Cloudflare R2. Public images retain current CDN delivery. Private images use a separate R2 bucket with no public domain, short-lived signed Worker delivery, and database permissions matching existing owner, conversation, trip and staff/partner access. Supabase retains authentication and permission metadata, not active image delivery.

Preserve logical bucket/path references so existing messages and gallery rows remain compatible. Copy and verify three existing private images before switching readers; retain existing originals as migration backups until verified. Route mixed document uploads by image MIME type; documents/audio/video remain unchanged. Ensure owner deletion, visibility changes and account erasure remove R2 objects. Private responses must never enter public caches.

Validate anonymous denial, cross-user denial, conversation/trip membership, partner/staff permissions, signed URL tampering/expiry, deletion, and existing public-image behavior. Deploy database, Worker, functions and frontend, then run production E2E with disposable fixtures.

## Implementation and verification

- Applied `20261204103020_private_images_cloudflare`; service-only writes and authenticated RLS reads preserve gallery visibility, conversation membership, trip membership, owner deletion, partner and staff tiers.
- Private bytes use `queer-guide-private-images`, with r2.dev access disabled and no public custom domain. Worker verifies HMAC/expiry before R2 reads, sends private/no-store headers and refuses image-resizing subrequests. Client image builders never wrap signed paths in public resizing URLs.
- Copied all three existing private images and compared SHA-256 plus byte lengths. Original migration backups stay private; normal deletion/account erasure removes backup bytes with active R2 bytes. Temporary migration function removed after verification.
- Public SVG artwork, QR logos and generated previews now upload to Cloudflare. QR SDK/root-link integration fixtures enforce the new fixed CDN paths. Non-image documents, audio and video retain existing storage.
- Production API fixtures verified ten permission/lifecycle groups, including cross-user denial, gallery visibility changes, chat membership removal, trip membership, staff/partner separation, unsigned/tampered/expired URLs, public resize denial, deletion and account erasure. Disposable accounts and media removed.
- Worker: 28 tests and strict TypeScript pass. Private API/client/DAM regressions pass; journal failure cleanup has three dedicated tests. Full frontend typecheck has no new errors (574 baseline). Production build, frozen Redirects deployment check, actual root-link contracts and all five native SDK contracts pass.
- DAM grid/detail previews refuse public URLs for private assets and resolve signed Cloudflare images instead; 11 preview/utility/detail tests pass.

## Post-release erasure verification

Production verification exposed SQLSTATE 57014 before the R2 purge stage: reviewer attribution updates scanned `ingestion_staging` (about 312k rows, 1.8 GB total) and `tag_suggestions`. Added non-null reviewer indexes, built concurrently on production and recorded in `20261204121257_image_erasure_reviewer_indexes`. Both indexes are valid. Ingestion lookup changed from sequential scan cost 69,242 to index scan cost 2.50; tag lookup changed from 1,608 to 2.36.

After this fix, all 11 production private-image permission/lifecycle checks pass, including desktop/mobile Chrome rendering with CORS/CSP and actual account erasure. Public production browser suite passes all 18 tests. DAM public→internal→partner→public round trips preserve bytes and revoke previous delivery URLs. Disposable accounts and objects are removed.

## Retiring Supabase image backups

The retirement inventory contains 34,733 image objects (7,886,111,014 bytes). All Cloudflare copies passed checksum and size verification: 34,727 single-part public objects matched MD5 ETags; three multipart public objects and three private objects matched SHA-256. Two tiny legacy test objects below the pull-through size threshold were copied directly. Neither R2 bucket expires completed images.

Retain known ownership separately from removed storage rows: 99 legacy avatar, flyer, feedback and tag-image bindings were verified in `public_image_uploads_r2`. Erasure resolves their `/r/` delivery aliases to physical R2 keys and purges both source URLs and legacy cache prefixes. A live disposable-account canary verified delivery after source removal, then erasure of R2 bytes and previously cached resized output.

Background health, optimization, hashing, logo, flyer and vision readers resolve retired public Supabase sources to their persistent R2 copies. Render URLs resolve to the verified original before downstream processing. Private signed/authenticated URLs retain their access rules. Remove source bytes through the Storage API only; preserve buckets and application metadata for compatibility. Full edge-function discovery passed 2,650 tests; broader entrypoint checking reported the same 11 pre-existing errors as `main`, with no new errors.

Storage API retirement completed for all 34,733 originals. Fresh production inventory reports zero storage objects, with all 30 buckets retained, 99 legacy ownership bindings and three private R2 records. All three private R2 objects passed SHA-256 verification again after source deletion. Twelve production private-image and lifecycle checks passed, including actual account erasure and a country-cover health probe against its surviving R2 copy.
