# Retired maker reader guard

Approved: 2026-12-06, owner selected server reader guard.

## Problem

The maker reader resolves direct slugs and historical slug aliases without filtering publication lifecycle. Retired or rejected makers can therefore retain public detail pages after editorial retirement.

## Change

Filter the resolved target in `api_private.get_marketplace_brand(text)` to publication states `published` and `draft`. Apply the predicate after direct-slug and alias resolution so both paths share the same lifecycle rule. Keep the existing public wrapper, result columns, grants, story gating, portrait attribution gating and verified ownership gating.

Draft maker identity and product browsing remain supported. Do not change maker lifecycle records or ownership decisions through this migration.

## Alternatives

A frontend guard would require additional API fields and leave other callers exposed. Filtering only published makers would remove existing draft browsing. The approved server predicate avoids both changes.

## Verification and release

Use disposable PostgreSQL to exercise the actual reader and wrapper as anonymous and authenticated roles. Check direct slugs and aliases for published, draft, retired and rejected makers; verify story, ownership and portrait gates remain intact. Check idempotent migration replay and unchanged function privileges. Run migration checks and existing maker page tests. Release through protected CI and the normal Supabase deployment. Verify retired pages and aliases disappear live while draft and published controls still work.
