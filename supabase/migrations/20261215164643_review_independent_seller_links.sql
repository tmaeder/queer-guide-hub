-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215164643 with no repo file — the signature of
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
-- A seller profile need not be configured as a shop-feed/API integration.
-- Keep explicit relationship proposals, existing links and editorial holds.
set local lock_timeout='5s';
do $seller_policy$
declare signature text;d text;
 previous_roles text:=$a$o.roles <@ array['community','support','advocacy','organizer']::text[]$a$;
 next_roles text:=$a$o.roles <@ array['community','support','advocacy','organizer','seller']::text[]$a$;
 previous_holds text:=$a$array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution']$a$;
 next_holds text:=$a$array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']$a$;
begin
 foreach signature in array array['api_private.organization_link_is_optional(uuid)',
  'api_private.reconcile_optional_organization_links(integer,boolean)','public.refresh_business_brand_quality()'] loop
  d:=regexp_replace(pg_get_functiondef(signature::regprocedure),'--[^'||chr(10)||']*','','g');
  if (length(d)-length(replace(d,previous_roles,'')))/length(previous_roles)<>1
  then raise exception 'Independent seller role contract changed: %',signature;end if;
  d:=replace(d,previous_roles,next_roles);
  if signature='api_private.organization_link_is_optional(uuid)' then
   if (length(d)-length(replace(d,$a$not in('approved','rejected')$a$,'')))/length($a$not in('approved','rejected')$a$)<>1
    or (length(d)-length(replace(d,previous_holds,'')))/length(previous_holds)<>1
    or (length(d)-length(replace(d,'return not (','')))/length('return not (')<>1
   then raise exception 'Independent seller protection contract changed';end if;
   d:=replace(d,$a$not in('approved','rejected')$a$,$a$<>'rejected'$a$);
   d:=replace(d,previous_holds,next_holds);
   d:=replace(d,'return not (',$a$if exists(select 1 from public.review_queue held
    where held.entity_type in('organization','organizations') and held.entity_id=o.id and held.status='pending'
     and (held.resolved_by is not null or coalesce(held.details,'{}') ?|
      array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
   then return false;end if;
   return not ($a$);
  elsif signature='api_private.reconcile_optional_organization_links(integer,boolean)' then
   if (length(d)-length(replace(d,'independent_organization:v2','')))/length('independent_organization:v2')<>1
    or (length(d)-length(replace(d,$a$not in('approved','rejected')$a$,'')))/length($a$not in('approved','rejected')$a$)<>1
   then raise exception 'Independent seller recovery contract changed';end if;
   d:=replace(d,'independent_organization:v2','independent_organization:v3');
   d:=replace(d,$a$not in('approved','rejected')$a$,$a$<>'rejected'$a$);
  else
   -- Brand recovery may already have extended both native producer hold filters.
   if (length(d)-length(replace(d,previous_holds,'')))/length(previous_holds)=2 then
    d:=replace(d,previous_holds,next_holds);
   elsif (length(d)-length(replace(d,next_holds,'')))/length(next_holds)<>2 then
    raise exception 'Independent seller producer holds changed';
   end if;
  end if;
  execute d;
 end loop;
end $seller_policy$;
;
