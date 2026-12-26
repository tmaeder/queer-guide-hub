# Content rule guard

SQL rules that change content run through `api_private.run_content_rule(slug)` (`99991798320443`).
It counts the records a run changed from `content_revisions` before the transaction commits.

| Mode | Effect |
|---|---|
| `live` | Changes are saved. If the last 24 hours exceed the limit, this run is rolled back and the rule stops. |
| `preview` | The rule runs at most once an hour and is always rolled back. Use it for new rules. |
| `halted` | Stopped by the alarm. An admin allows the changes (no limit for 24 hours) or switches to test mode. |

- **Limit:** the rule's own maximum if set. Otherwise 5,000 records a day in the first week, then three
  times the busiest day of the last 14, at least 300.
- **Where:** Admin → Automation → All automations → open a rule. A stopped rule is shown at the top of the
  list, and the nightly pipeline health check fails.
- **Add a rule:** `select api_private.content_rule_adopt('<slug>');` It must be one `SELECT` in pg_cron.
  `content_rule_release('<slug>')` restores the original command.
- **New rule in test mode:** adopt it in the migration that schedules it, then
  `update public.content_rule_guards set mode='preview' where slug='<slug>';`

Not covered: rules in edge functions (their writes are separate transactions and cannot be rolled back
together), and functions that set `app.actor` to a name without the `system:` prefix, because those changes
are recorded as declared (`event_tag_link`, `tag_plural_merge`).
