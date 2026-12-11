-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261211202514 with no repo file — the signature of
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
create or replace function api_private.guard_content_insert() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text:=case TG_TABLE_NAME when 'events' then 'event' else 'venue' end;existing uuid;d jsonb:=to_jsonb(NEW);
begin
 if NEW.duplicate_of_id is not null or coalesce(d->>'review_status','')='archived' or coalesce(d->>'status','')='archived' or d->>'closed_at' is not null then return NEW;end if;
 -- Reversing a soft merge deliberately restores the original identity.
 if TG_OP='UPDATE' and OLD.duplicate_of_id is not null then return NEW;end if;
 perform api_private.lock_content_identity(kind,d);
 existing:=api_private.resolve_content_identity(kind,d);
 if existing is not null then raise unique_violation using message='Matching content already exists',detail='canonical_id='||existing::text,hint='Use the canonical record or resolve duplicate candidates before retrying.',constraint='content_identity_guard';end if;
 return NEW;
end$$;
create trigger zzzzzzzz_content_identity_update_guard before update of name,city_id,country_id,address,phone_e164,platform_ids,data_source,external_id on public.venues for each row execute function api_private.guard_content_insert();
create trigger zzzzzzzz_content_identity_update_guard before update of title,city_id,country_id,start_date,end_date,venue_id,venue_name,edition,parent_event_id,date_status,data_source,external_id on public.events for each row execute function api_private.guard_content_insert();
;
