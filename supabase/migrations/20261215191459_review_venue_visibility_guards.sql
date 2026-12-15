-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215191459 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Exact-name and researched candidates need the same publication guards as
-- discovered candidates. Revalidate under the existing target-row lock too.
set local lock_timeout='5s';
do $venue_visibility$
declare d text;
 context_anchor text:=$a$and v.duplicate_of_id is null and v.closed_at is null
 and (lower(btrim(v.name))$a$;
 apply_anchor text:=$a$if not api_private.jev_venue_automation_allowed(e) then raise exception 'protected_venue_link';end if;$a$;
 branch_anchor text:=$a$if c.family='venue' and k#>>'{payload,venue_id}' is not null then$a$;
 visibility_guard text:=$a$
 if not exists(select 1 from public.venues target where target.id=(k#>>'{payload,venue_id}')::uuid
  and target.duplicate_of_id is null and target.closed_at is null and target.review_status='approved'
  and target.seo_indexable and coalesce(target.closure_status,'open')='open' and not coalesce(target.safety_gated,false))
 then raise exception 'canonical_venue_unavailable';end if;$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,context_anchor,'')))/length(context_anchor)<>1
 then raise exception 'Venue candidate visibility contract changed';end if;
 execute replace(d,context_anchor,$a$and v.duplicate_of_id is null and v.closed_at is null
 and v.review_status='approved' and v.seo_indexable and coalesce(v.closure_status,'open')='open'
 and not coalesce(v.safety_gated,false)
 and (lower(btrim(v.name))$a$);
 d:=regexp_replace(pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,apply_anchor,'')))/length(apply_anchor)=1 then
  execute replace(d,apply_anchor,apply_anchor||visibility_guard);
 elsif strpos(d,'api_private.jev_venue_automation_allowed(')=0
  and (length(d)-length(replace(d,branch_anchor,'')))/length(branch_anchor)=1 then
  -- Older snapshot writers predate discovery's locks and manual-field guard.
  execute replace(d,branch_anchor,branch_anchor||$a$
 perform 1 from public.events ev where ev.id=e for update;
 perform 1 from public.venues target where target.id=(k#>>'{payload,venue_id}')::uuid for update;
 perform 1 from public.review_queue held where held.entity_type='event' and held.entity_id=e
  and held.review_type='venue_link_candidate' order by held.id for update;
 perform 1 from public.event_quality_issues held where held.event_id=e and held.issue_code='NAMED_VENUE_UNLINKED'
  order by held.id for update;
 $a$||apply_anchor||visibility_guard);
 else raise exception 'Venue apply visibility contract changed';end if;
end $venue_visibility$;

;

