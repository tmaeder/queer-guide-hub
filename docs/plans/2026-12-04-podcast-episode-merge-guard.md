# Podcast episode merge guard

Review found distinct podcast episodes merged under rewritten show-level titles.
Each affected pair has different publisher episode URLs and different audio files.

User selected narrow guard on 4 December 2026. Block a new duplicate pointer when
both records are podcasts and both episode URLs and audio assets differ. Keep exact
episode reimports, shared audio assets, missing metadata and non-podcast merges on
existing paths. Ignore audio query strings, which can contain rotating signatures.

Enforce at database write boundary so direct updates and merge routines share the
same protection. Rejection rolls back surrounding merge changes. Do not change
publication, consent, source permissions or existing duplicate pointers.

Validate actual migration in isolated PostgreSQL with blocked distinct episodes,
allowed exact imports, signed audio links, missing data, mixed media and rollback
of related changes. Merge and deploy migration, verify live guard, then continue
audited repairs of proven historical false merges.
