-- Review queue: organizations are real entities, not missing ones (2026-12-23).
--
-- run_review_queue_close_unactionable() rejects open proposals whose entity is
-- gone. Its existence check lists city, venue, personality, village,
-- marketplace and tag. 'organization' joined review_field_registry with the
-- org cover photo work (99991797970906) and was never added here, so every
-- organization proposal read as entity_missing and was auto-rejected within
-- five minutes: all 4 org cover photos proposed on 2026-12-23 (Human Rights
-- Campaign, Kantonsspital Baden, Fetish Social Limburg, Kinkstar) were closed
-- that way while the organizations exist.
--
-- Adds an organization arm with the same meaning as the others: merged away
-- (duplicate_of_id) or not active (archived/draft) closes the proposal; a
-- missing row is still caught by the NOT EXISTS arm. Patched in place with
-- exactly-once anchors. The four wrongly closed proposals are reopened.

do $patch$
declare
  v_def text := pg_get_functiondef('public.run_review_queue_close_unactionable(integer)'::regprocedure);
  v_arm_at text := '        WHEN ''marketplace'' THEN (';
  v_arm text := '        WHEN ''organization'' THEN (
          SELECT CASE WHEN o.duplicate_of_id IS NOT NULL                  THEN ''merged_away''
                      WHEN o.status IS DISTINCT FROM ''active''           THEN ''inactive''
                 END
            FROM public.organizations o WHERE o.id = q.entity_id)
';
  v_exists_at text := 'UNION ALL SELECT 1 FROM public.unified_tags t WHERE q.entity_type=''tag'' AND t.id=q.entity_id))';
  v_exists text := 'UNION ALL SELECT 1 FROM public.unified_tags t WHERE q.entity_type=''tag'' AND t.id=q.entity_id
            UNION ALL SELECT 1 FROM public.organizations o WHERE q.entity_type=''organization'' AND o.id=q.entity_id))';
begin
  if position('public.organizations o WHERE q.entity_type=''organization''' in v_def) > 0 then
    raise notice 'run_review_queue_close_unactionable: organizations already covered';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_arm_at, ''))) / length(v_arm_at) <> 1 then
    raise exception 'anchor % does not occur exactly once', v_arm_at;
  end if;
  if (length(v_def) - length(replace(v_def, v_exists_at, ''))) / length(v_exists_at) <> 1 then
    raise exception 'anchor % does not occur exactly once', v_exists_at;
  end if;
  execute replace(replace(v_def, v_arm_at, v_arm || v_arm_at), v_exists_at, v_exists);
end
$patch$;

-- Reopen what the missing arm closed: only organization rows closed as
-- entity_missing whose organization exists and is active.
update public.entity_review_queue q
   set status = 'open', reviewer_id = null, reviewed_at = null, reviewer_note = null
 where q.entity_type = 'organization'
   and q.status = 'rejected'
   and q.reviewer_id is null
   and q.reviewer_note like 'auto-unactionable: entity_missing%'
   and exists (select 1 from public.organizations o
                where o.id = q.entity_id and o.duplicate_of_id is null and o.status = 'active')
   and not exists (select 1 from public.entity_review_queue o2
                    where o2.entity_type = q.entity_type and o2.entity_id = q.entity_id
                      and o2.field = q.field and o2.status = 'open');

do $verify$
declare v_def text := regexp_replace(pg_get_functiondef('public.run_review_queue_close_unactionable(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('FROM public.organizations o WHERE q.entity_type=''organization'' AND o.id=q.entity_id' in v_def) = 0 then
    raise exception 'close_unactionable: organizations missing from the existence check';
  end if;
  if position('WHEN ''organization'' THEN' in v_def) = 0 then
    raise exception 'close_unactionable: no organization arm';
  end if;
end
$verify$;
