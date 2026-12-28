-- A catalogue archive is an editorial withdrawal, not an organiser cancellation.
-- Reuse the existing review_status='archived' and public-switch contract for
-- events. The existence/liveness decision workflow remains independent. Keep
-- event dates, status, liveness, source receipts, attendees and all foreign
-- keys untouched. No historical event is updated by installing this migration.

create or replace function api_private.event_editorial_archive_visibility()
returns trigger language plpgsql set search_path='' as $fn$
begin
 if new.review_status='archived' then
   new.is_public:=false;
   new.seo_indexable:=false;
 end if;
 return new;
end;
$fn$;
revoke all on function api_private.event_editorial_archive_visibility() from public,anon,authenticated,service_role;
drop trigger if exists zzzzzzzzzzzzzzz_event_editorial_archive_visibility on public.events;
create trigger zzzzzzzzzzzzzzz_event_editorial_archive_visibility
 before insert or update on public.events for each row
 execute function api_private.event_editorial_archive_visibility();

-- Ordinary private events retain creator and group access. Editorially
-- withdrawn events are staff-only; this also protects any linked event
-- sources/translations that inherit the existing event SELECT policy.
drop policy if exists events_editorial_archive_staff_only on public.events;
create policy events_editorial_archive_staff_only on public.events
 as restrictive for select to anon,authenticated using (
   review_status is distinct from 'archived'
   or (select api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]))
 );

create or replace function api_private.archive_event_editorial(p_id uuid)
returns jsonb language plpgsql set search_path='' as $fn$
declare
 before_row record; after_row record; snapshot jsonb;
begin
 select e.review_status,e.is_public,e.seo_indexable,e.status,e.liveness_status
  into before_row from public.events e where e.id=p_id for update;
 if not found then raise exception 'Event not found'; end if;
 if before_row.review_status='archived' then
   return jsonb_build_object('archived',true,'already_archived',true);
 end if;
 snapshot:=jsonb_build_object('archive_contract','event_editorial_archive:v1',
   'prev_review_status',before_row.review_status,'prev_is_public',before_row.is_public,
   'prev_seo_indexable',before_row.seo_indexable,'event_status',before_row.status,
   'liveness_status',before_row.liveness_status);
 update public.events e set review_status='archived',is_public=false,seo_indexable=false,updated_at=now()
  where e.id=p_id returning e.review_status,e.is_public,e.seo_indexable,e.status,e.liveness_status into after_row;
 if not found or after_row.review_status is distinct from 'archived'
   or after_row.is_public is distinct from false or after_row.seo_indexable is distinct from false
   or after_row.status is distinct from before_row.status or after_row.liveness_status is distinct from before_row.liveness_status
 then raise exception 'Event editorial archive postcondition failed'; end if;
 return snapshot||jsonb_build_object('archived',true);
end;
$fn$;
revoke all on function api_private.archive_event_editorial(uuid) from public,anon,authenticated,service_role;

create or replace function api_private.restore_event_editorial(p_id uuid)
returns jsonb language plpgsql set search_path='' as $fn$
declare
 before_row record; after_row record; snapshot jsonb; last_action text;
begin
 select e.review_status,e.is_public,e.seo_indexable,e.status,e.liveness_status,e.duplicate_of_id
  into before_row from public.events e where e.id=p_id for update;
 if not found then raise exception 'Event not found'; end if;
 if before_row.review_status is distinct from 'archived' then
   raise exception 'Event is not editorially archived';
 end if;
 if before_row.duplicate_of_id is not null then raise exception 'Merged event cannot be restored'; end if;
 select a.action,a.details into last_action,snapshot from public.admin_lifecycle_audit a
  where a.entity_type='event' and a.entity_id=p_id and a.action in('archive','restore')
  order by a.created_at desc,a.id desc limit 1;
 if last_action is distinct from 'archive'
   or snapshot->>'archive_contract' is distinct from 'event_editorial_archive:v1'
   or not(snapshot ? 'prev_review_status')
   or jsonb_typeof(snapshot->'prev_review_status') not in ('string','null')
   or snapshot->>'prev_review_status'='archived'
   or jsonb_typeof(snapshot->'prev_is_public') is distinct from 'boolean'
   or jsonb_typeof(snapshot->'prev_seo_indexable') is distinct from 'boolean'
 then raise exception 'No reviewed editorial archive snapshot; event remains hidden'; end if;
 update public.events e set review_status=snapshot->>'prev_review_status',
   is_public=(snapshot->>'prev_is_public')::boolean,
   seo_indexable=(snapshot->>'prev_seo_indexable')::boolean,updated_at=now()
  where e.id=p_id returning e.review_status,e.is_public,e.seo_indexable,e.status,e.liveness_status into after_row;
 if not found or after_row.review_status is distinct from snapshot->>'prev_review_status'
   or after_row.is_public is distinct from (snapshot->>'prev_is_public')::boolean
   or after_row.seo_indexable is distinct from (snapshot->>'prev_seo_indexable')::boolean
   or after_row.status is distinct from before_row.status or after_row.liveness_status is distinct from before_row.liveness_status
 then raise exception 'Event editorial restore postcondition failed'; end if;
 return jsonb_build_object('restored',true,'archive_contract','event_editorial_archive:v1',
   'review_status',after_row.review_status,'is_public',after_row.is_public,'seo_indexable',after_row.seo_indexable);
end;
$fn$;
revoke all on function api_private.restore_event_editorial(uuid) from public,anon,authenticated,service_role;

-- The existing owner-checked dispatcher still writes its single audit record
-- in the same transaction as these helpers. Repeated archive must not replace
-- the previous-state snapshot. Do not call the existence liveness routines.
do $patch$
declare
 d text; code text; r record;
begin
 for r in select * from (values
  ('api_private.archive_entity(text,uuid,text)',
   $a$      perform public._existence_apply_archive('event', p_id, coalesce(p_reason, 'admin archive'), '{}'::jsonb, v_actor);
      v_result := jsonb_build_object('archived', true);$a$,
   $b$      v_result := api_private.archive_event_editorial(p_id);
      if v_result->>'already_archived'='true' then return v_result; end if;$b$),
  ('api_private.restore_entity(text,uuid)',
   $a$      v_result := jsonb_build_object('restored', public._existence_apply_reopen('event', p_id, v_actor));$a$,
   $b$      v_result := api_private.restore_event_editorial(p_id);$b$),
  ('api_private.geo_cms_record(uuid)',
   $a$from events e where e.duplicate_of_id is null and e.status is distinct from 'cancelled'$a$,
   $b$from events e where e.duplicate_of_id is null and e.review_status is distinct from 'archived'$b$)
 ) as x(signature,anchor,replacement)
 loop
  d:=pg_get_functiondef(r.signature::regprocedure);
  code:=regexp_replace(pg_get_functiondef(r.signature::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position(r.replacement in code)>0 then continue; end if;
  if (length(code)-length(replace(code,r.anchor,'')))/length(r.anchor)<>1
   or (length(d)-length(replace(d,r.anchor,'')))/length(r.anchor)<>1
  then raise exception 'Event editorial lifecycle anchor changed: %',r.signature; end if;
  execute replace(d,r.anchor,r.replacement);
 end loop;
end;
$patch$;
