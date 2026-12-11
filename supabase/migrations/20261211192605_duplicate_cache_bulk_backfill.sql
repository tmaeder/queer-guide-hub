-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261211192605 with no repo file — the signature of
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
create or replace function api_private.backfill_content_identity(kind text,batch_size integer default 1000) returns integer
language plpgsql set search_path='' set jit='off' as $fn$
declare tab text; count_written integer;
begin
 tab:=case kind when 'event' then 'events' when 'venue' then 'venues' end;
 if tab is null then raise exception 'Unsupported identity type'; end if;
 execute format($query$
 with batch as materialized (
 select to_jsonb(t) d from public.%I t where t.duplicate_of_id is null
  and coalesce(t.review_status,'')<>'archived' and %s
  and not exists(select 1 from api_private.content_identity_cache c where c.entity_type=$1 and c.entity_id=t.id)
  order by t.id limit $2
 )
 insert into api_private.content_identity_cache(entity_type,entity_id,city_id,country_id,name_key,core_tokens,
 street_key,house_number,source_slug,source_entity_id,start_date,venue_id,document)
 select $1,(d->>'id')::uuid,(d->>'city_id')::uuid,(d->>'country_id')::uuid,
 public.dedup_despace(coalesce(d->>'name',d->>'title')),public.dedup_core_tokens(coalesce(d->>'name',d->>'title'),d->>'city'),
 public.dedup_street_key(d->>'address'),public.dedup_house_number(d->>'address'),
 nullif(api_private.provider_identity_key(d->>'data_source'),''),nullif(btrim(d->>'external_id'),''),
 (d->>'start_date')::timestamptz,(d->>'venue_id')::uuid,jsonb_build_object('id',d->'id','name',d->'name','title',d->'title','city',d->'city','city_id',d->'city_id','country',d->'country','country_id',d->'country_id','address',d->'address','website',d->'website','website_domain',d->'website_domain','phone',d->'phone','phone_e164',d->'phone_e164','email',d->'email','platform_ids',d->'platform_ids','start_date',d->'start_date','end_date',d->'end_date','venue_id',d->'venue_id','venue_name',d->'venue_name','edition',d->'edition','parent_event_id',d->'parent_event_id','event_type',d->'event_type','festival_id',d->'festival_id','date_status',d->'date_status','data_source',d->'data_source','external_id',d->'external_id','quality_score',d->'quality_score','is_featured',d->'is_featured','created_at',d->'created_at')||jsonb_build_object('substance',((nullif(btrim(d->>'address'),'') is not null)::int+(nullif(d->>'website','') is not null)::int+(length(coalesce(d->>'description',''))>60)::int+(nullif(d->>'phone','') is not null)::int)) from batch
 -- A concurrent writer's entry is newer than the backfill snapshot.
 on conflict(entity_type,entity_id) do nothing
 $query$,tab,case kind when 'event' then 'coalesce(t.status,'''')<>''archived''' else 't.closed_at is null' end)
 using kind,least(greatest(batch_size,1),10000);
 get diagnostics count_written=row_count;
 return count_written;
end $fn$;
;
