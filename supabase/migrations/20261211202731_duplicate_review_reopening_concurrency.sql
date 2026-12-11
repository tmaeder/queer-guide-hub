-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261211202731 with no repo file — the signature of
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
create or replace function api_private.dedup_pair_blocked(kind text,a uuid,b uuid) returns boolean language plpgsql set search_path='' as $$
declare q public.dedup_review_queue;fingerprint text;
begin
 if exists(select 1 from public.dedup_review_queue where entity_type=kind and status='rejected' and decision_kind='human_distinct' and least(keep_id,drop_id)=least(a,b) and greatest(keep_id,drop_id)=greatest(a,b)) then return true;end if;
 if exists(select 1 from public.dedup_review_queue where entity_type=kind and status='open' and least(keep_id,drop_id)=least(a,b) and greatest(keep_id,drop_id)=greatest(a,b)) then return false;end if;
 select * into q from public.dedup_review_queue where entity_type=kind and status='rejected' and least(keep_id,drop_id)=least(a,b) and greatest(keep_id,drop_id)=greatest(a,b) order by reviewed_at desc nulls last limit 1;
 if not found then return false;end if;
 if kind not in ('event','venue') then return true;end if;
 fingerprint:=api_private.dedup_pair_fingerprint(kind,a,b);
 if q.evidence_fingerprint is not distinct from fingerprint then return true;end if;
 begin
  update public.dedup_review_queue set status='open',evidence_fingerprint=fingerprint where id=q.id;
 exception when unique_violation then null; -- Another writer already queued this pair.
 end;
 return false;
end$$;
do $patch$ declare definition text;begin
 select pg_get_functiondef('public.run_dedup_review_autoapprove(numeric,integer)'::regprocedure) into definition;
 definition:=replace(definition,$old$WHERE q.status = 'open'$old$,$new$WHERE q.status = 'open'
      AND NOT EXISTS(select 1 from public.dedup_review_queue excluded where excluded.entity_type=q.entity_type and excluded.status='rejected' and excluded.decision_kind='human_distinct' and least(excluded.keep_id,excluded.drop_id)=least(q.keep_id,q.drop_id) and greatest(excluded.keep_id,excluded.drop_id)=greatest(q.keep_id,q.drop_id))$new$);
 execute definition;
 select pg_get_functiondef('public.review_multilingual_event_batch(integer,integer,boolean)'::regprocedure) into definition;
 definition:=replace(definition,$old$and greatest(keep_id,drop_id)=greatest(r.aid,r.bid) limit 1;$old$,$new$and greatest(keep_id,drop_id)=greatest(r.aid,r.bid) order by case when status='approved' or (status='rejected' and decision_kind='human_distinct') then 0 when status='open' then 1 else 2 end,created_at desc limit 1;$new$);
 definition:=replace(definition,$old$    update public.dedup_review_queue set status='open',cluster=cluster||jsonb_build_object('auto_eligible',false,'translation_fingerprint',r.translation_fingerprint) where id=q.id;$old$,$new$    begin
     update public.dedup_review_queue set status='open',cluster=cluster||jsonb_build_object('auto_eligible',false,'translation_fingerprint',r.translation_fingerprint) where id=q.id;
    exception when unique_violation then null;
    end;$new$);
 execute definition;
end $patch$;
;
