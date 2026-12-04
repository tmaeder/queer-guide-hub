# All image delivery on Cloudflare

Approved: move remaining private image bytes and all image upload routes to Cloudflare R2. Public images retain current CDN delivery. Private images use a separate R2 bucket with no public domain, short-lived signed Worker delivery, and database permissions matching existing owner, conversation, trip and staff/partner access. Supabase retains authentication and permission metadata, not active image delivery.

Preserve logical bucket/path references so existing messages and gallery rows remain compatible. Copy and verify three existing private images before switching readers; retain existing originals as migration backups until verified. Route mixed document uploads by image MIME type; documents/audio/video remain unchanged. Ensure owner deletion, visibility changes and account erasure remove R2 objects. Private responses must never enter public caches.

Validate anonymous denial, cross-user denial, conversation/trip membership, partner/staff permissions, signed URL tampering/expiry, deletion, and existing public-image behavior. Deploy database, Worker, functions and frontend, then run production E2E with disposable fixtures.
