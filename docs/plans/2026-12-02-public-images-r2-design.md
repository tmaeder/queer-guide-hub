# Public image storage in R2

Approved: migrate public raster images and public image uploads to Cloudflare R2. Keep signed/private files in Supabase. Reuse the image-cdn mirror and authenticated upload-image-r2 function. Copy existing public objects without removing originals or rewriting provenance URLs; verify every copy by HEAD against R2.

New user uploads are namespaced per owner and recorded in a service-only ownership registry so removal and account erasure continue to remove actual R2 bytes. CMS rows use existing source_url for R2 objects. Non-image documents, fonts, SVG brand artwork and private DAM uploads keep their existing storage paths.

Validate ownership checks, upload/delete flows, private-media routing, upload component behavior, Worker and frontend checks, deploy changed functions/Worker/site, then rerun production E2E.

## Validation and delivery

- Public storage inventory: 34,730 image objects, 7,877,596,360 bytes. 34,728 mirrored; two sub-100-byte test fixtures rejected by existing validation. Original objects retained as migration backups.
- Cloudflare automatic format negotiation: sample 320px photo is 26,248 bytes as AVIF versus 43,671 as WebP; repeat request confirmed CF-Cache-Status HIT and Vary: Accept.
- Ownership registry is service-only, RLS enabled, with account erasure removing R2 bytes before auth-user deletion. Production fixtures verified upload, independent upload lifecycles, cross-user denial, owner deletion, account erasure, and anonymous registry denial; synthetic accounts removed.
- New Worker and five changed Edge Functions deployed. Worker tests and Deno checks pass. Frontend tests, lint, build and bundle gate pass; complete CI runs before frontend release.
