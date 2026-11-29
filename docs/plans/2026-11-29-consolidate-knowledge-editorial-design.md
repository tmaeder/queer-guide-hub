# Consolidate knowledge editorial in the existing CMS

Approved in chat on 29 November 2026: give each tag and personality one editing home. The separate knowledge editor duplicates the canonical content editor.

## Decisions

- Add an Editorial review tab to saved tag and personality records, for the existing admin/moderator review roles. Reuse the current proposal editor, evidence, visual rights, specialist gate and approval actions.
- Show private draft status and a concise validation blocker alongside matching records in existing content lists. Load summaries once per list rather than querying per row.
- Put pending knowledge decisions in the central Review queue with links directly to the record's Editorial review tab. Keep batch acceptance and automation controls there as secondary controls.
- Redirect old knowledge-editorial bookmarks to the corresponding CMS record when an entry is specified, or the central knowledge review queue otherwise. Remove the duplicate sidebar destination after these paths work.
- Preserve the proposal/batch/event data and all server-side validation, approval, role and publication guards. Do not migrate article content, approvals or assets.

## Alternatives considered

Keeping both editors with cross-links is smaller but leaves competing editing homes. Replacing the CMS with the pilot editor would lose the existing vocabulary, aliases and content-management tools. Integrating review into existing records retains both capabilities without duplicating editing surfaces.

## Constraints and validation

All 30 pilot entries remain unpublished; the four medical drafts remain pending specialist review, automatic publication remains off, and the consent diagram remains unassigned. Existing budget caps remain unchanged. No data mutation is needed for this UI consolidation.

Test record scoping, latest-proposal selection, legacy links, central pending decisions and the existing draft-save/validation/approval controls. Run relevant CMS/navigation regressions, lint and typecheck; inspect the integrated desktop/mobile editor and review queue. Verify production state remains unchanged after deployment.
