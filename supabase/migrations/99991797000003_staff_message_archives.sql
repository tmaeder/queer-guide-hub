-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991797000003 with no repo file — the signature of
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
create table public.staff_message_archives (
 source_type text not null check (source_type in ('email','contact','report')),
 source_id uuid not null,
 archived_by uuid not null references auth.users(id),
 archived_at timestamptz not null default now(),
 primary key (source_type, source_id)
);
alter table public.staff_message_archives enable row level security;
revoke all on public.staff_message_archives from anon, authenticated;
grant select on public.staff_message_archives to authenticated;
grant all on public.staff_message_archives to service_role;
create policy staff_message_archives_admin_read on public.staff_message_archives
 for select to authenticated using (
 exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin')
 );

create or replace function public.staff_message_archive(p_source_type text, p_source_id uuid, p_restore boolean default false)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then
  raise exception 'admin_required' using errcode='42501';
 end if;
 if p_source_type is null or p_source_id is null or p_restore is null or p_source_type not in ('email','contact','report') then
  raise exception 'invalid_source' using errcode='22023';
 end if;
 if not (
  (p_source_type='email' and exists(select 1 from public.email_ingestions where id=p_source_id and ai_extraction->>'source'='public_admin_email')) or
  (p_source_type='contact' and exists(select 1 from public.contact_submissions where id=p_source_id)) or
  (p_source_type='report' and exists(select 1 from public.community_submissions where id=p_source_id and content_type in ('feedback','correction')))
 ) then raise exception 'source_not_found' using errcode='P0002'; end if;
 if p_restore then
  delete from public.staff_message_archives where source_type=p_source_type and source_id=p_source_id;
  if p_source_type='report' then
   update public.community_submissions set feedback_status='new' where id=p_source_id and feedback_status='done';
  end if;
 else
  insert into public.staff_message_archives(source_type,source_id,archived_by)
   values(p_source_type,p_source_id,(select auth.uid())) on conflict do nothing;
 end if;
end $$;
revoke all on function public.staff_message_archive(text,uuid,boolean) from public,anon;
grant execute on function public.staff_message_archive(text,uuid,boolean) to authenticated;
;
