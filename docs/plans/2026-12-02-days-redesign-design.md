# Awareness days: calendar and connected guides

Approved by user 2026-12-02.

Extend queer.guide's established paper-and-ink, subway-inspired visual system. Read mode: help visitors understand each observance and find related community activity.

- Index: clear date-led upcoming section; summaries visible; month navigation and a complete calendar with country-specific dates. Never imply zero linked events means a day has no value.
- Guides: meaning and sourced origins before event listings; regional dates; practical ways to participate; relevant glossary and history links; sources; return path to calendar. Retain news, maps, past years, sign-in notices and event safety filtering.
- Discovery: include days in existing browse navigation and link from events and history using established components.
- Content: improve all 12 published records in the shared database so metadata, homepage, calendar and guides use the same descriptions. No new schema or automatic content generation.
- Accessibility: visible focus, touch targets, responsive date-led rows, semantic sections, honest loading/error/empty states. No celebratory treatment or countdown on memorial days; coming out remains a personal choice.
- Validation: targeted unit and integration tests, typecheck, lint and production build; desktop/mobile browser checks; deploy through existing main-branch workflow and verify live routes and content.

## Historical event audit

User extended scope to past-event assignments. Audited 75,715 non-duplicate past records (2001–2026) against all 12 observances using existing title/description/source patterns, then a wider spelling search. Hand-read unmatched candidates. Added 29 reviewed associations across six observances, including older IDAHOBIT, World AIDS Day and remembrance records, hashtag SpiritDay, Trans* spellings and German remembrance titles. Updated those narrow name variants so future matching recognises them. Existing rejected/human decisions and event dates remain intact; ambiguous broad programme mentions remain unassigned. Reproducible data patch and in-transaction assertions: `supabase/ops/observance-event-backfill-20261202.sql`.
