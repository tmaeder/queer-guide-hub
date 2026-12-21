# Venue reclassification

Export candidates before applying a decision. The view limits the cohort to
streetless venue rows with Pride, CSD, festival, parade, ski-week or cruise
names. Each row includes the original UUID and a suggested target type.

```sh
supabase db query --linked --agent=no --output csv "
select * from public.venue_reclassification_candidates order by suggested_type,id
" > venue-reclassification-dry-run.csv
```

Review the venue identity and select an existing organization or listed
festival in the same known geography. Call
`public.apply_venue_reclassification(venue_id, expected_name, target_type, target_id, true)`
as service role for the reviewed row. Use `organization` or `event_series` for the
target type. The final argument is required to apply.

The existing non-venue guard blocks archiving when events still reference the
venue. The source UUID and linked records stay intact. A previously approved
venue's old slug redirects to the target's current public slug. Restoring the
old venue disables its redirect while preserving the audit link.
