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
