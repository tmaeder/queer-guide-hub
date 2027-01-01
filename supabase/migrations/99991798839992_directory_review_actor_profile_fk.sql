-- review_queue.resolved_by is a FK to profiles.id, not auth.users.id.
-- Preserve the existing directory admin identity/authorization and verdict
-- behavior; map only the authenticated review actor to its exact profile
-- before the venue/organization review transition. Missing/ambiguous profile
-- fails closed. No data updates are executed by this migration.
do $patch$
declare
 src text := pg_get_functiondef('api_private.directory_admin(text,uuid,jsonb)'::regprocedure);
 anchor text := $old$ elsif action in ('venue','organization') and nullif(trim(params->>'reason'),'') is not null then
  insert into api_private.directory_decisions(kind,entity_id,verdict,evidence,locked)
  values(action,target,params->>'verdict',params,true)
  on conflict(kind,entity_id) do update set verdict=excluded.verdict,evidence=excluded.evidence,
   locked=true,checked_at=now(),revision=api_private.directory_decisions.revision+1;
  update public.review_queue set status='resolved',resolved_by=auth.uid(),resolved_at=now()
   where review_type='directory_evidence' and entity_type=action and entity_id=target and status='pending';$old$;
 replacement text := $new$ elsif action in ('venue','organization') and nullif(trim(params->>'reason'),'') is not null then
  declare v_reviewer_profile_id uuid;
  begin
   select p.id into strict v_reviewer_profile_id from public.profiles p where p.user_id=auth.uid();
  insert into api_private.directory_decisions(kind,entity_id,verdict,evidence,locked)
  values(action,target,params->>'verdict',params,true)
  on conflict(kind,entity_id) do update set verdict=excluded.verdict,evidence=excluded.evidence,
   locked=true,checked_at=now(),revision=api_private.directory_decisions.revision+1;
  update public.review_queue set status='resolved',resolved_by=v_reviewer_profile_id,resolved_at=now()
   where review_type='directory_evidence' and entity_type=action and entity_id=target and status='pending';
  end;$new$;
begin
 if position(replacement in src)>0 then
   if position(anchor in src)>0 then raise exception 'Unexpected duplicate directory review actor branch'; end if;
   return;
 end if;
 if length(src)-length(replace(src,anchor,''))<>length(anchor) then
  raise exception 'Unexpected directory_admin venue/organization branch; refusing to patch';
 end if;
 execute replace(src,anchor,replacement);
end
$patch$;
