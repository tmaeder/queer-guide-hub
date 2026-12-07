# Events and festivals improvements

Approved 2026-12-06: implement six recommendations, test, deploy, verify live.

Preserve festival brand → yearly event edition → programme child model.
1. Keep broad browse grouped; specific searches/categories expose children with parent context. Preserve series collapse and RLS in RPC and direct queries.
2. Show imported counts without implying completeness. Separate loading, failure and missing data.
3. Retain brands between editions: dates-unannounced view, latest edition, official website.
4. Brand page owns identity, history and programme preview; edition owns full timetable, tickets and attendance.
5. Festival → edition → child navigation.
6. Preserve shared city, dates and search across directories and destination links.

Validation: unit/component/SQL regressions, lint, typecheck, build, desktop/mobile browser, CI, live deployment and smoke checks.
