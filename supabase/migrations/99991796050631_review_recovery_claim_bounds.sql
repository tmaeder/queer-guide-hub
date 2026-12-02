set local lock_timeout='5s';
-- Bind catalog UUIDs to their primary keys. Materialize human holds once;
-- their low estimated cardinality previously caused repeated full scans.
-- Catalog rows being edited are skipped, keeping the four-job claim bounded.
do $patch$ declare definition text; old_text text; new_text text;begin
 definition:=pg_get_functiondef('public.logo_quality_claim_recovery(text,integer)'::regprocedure);
 old_text:=$old$c.item->>'entity_id'=j.entity_id::text$old$;
 new_text:=$new$j.entity_id=case when pg_input_is_valid(c.item->>'entity_id','uuid') then (c.item->>'entity_id')::uuid end$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.logo_quality_claim_recovery(text,integer), 0';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$   and not exists(select 1 from public.review_queue held where held.entity_id=j.entity_id and held.review_type='logo_quality'
    and (held.resolved_by is not null or coalesce(held.details,'{}') ?| array['manual_hold','manual_review_required','human_reviewed']))$old$;
 new_text:=$new$   and j.entity_id <> all(array(select held.entity_id from public.review_queue held where held.entity_id is not null and held.review_type='logo_quality'
    and (held.resolved_by is not null or coalesce(held.details,'{}') ?| array['manual_hold','manual_review_required','human_reviewed'])))$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.logo_quality_claim_recovery(text,integer), 1';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$current_record jsonb;$old$;
 new_text:=$new$current_record jsonb; claimed integer:=0;$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.logo_quality_claim_recovery(text,integer), 2';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$limit least(4,p_limit,allowed-used) for update of j,c skip locked$old$;
 new_text:=$new$limit 20 for update of j,c skip locked$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.logo_quality_claim_recovery(text,integer), 3';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$where id=$1 for update',r.entity_table)$old$;
 new_text:=$new$where id=$1 for update skip locked',r.entity_table)$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.logo_quality_claim_recovery(text,integer), 4';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$if current_record is null or current_record$old$;
 new_text:=$new$if current_record is null then continue;end if;
  if current_record$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.logo_quality_claim_recovery(text,integer), 5';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$return next job;$old$;
 new_text:=$new$return next job;
  claimed:=claimed+1;
  if claimed>=least(4,p_limit,allowed-used) then return;end if;$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.logo_quality_claim_recovery(text,integer), 6';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$   and not exists(select 1 from public.content_revisions h where h.source_table=j.entity_table and h.source_id=j.entity_id
    and h.actor_kind='human' and h.changed_fields&&array['logo_url'])$old$;
 new_text:=$new$$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery history guard changed';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$  if r.entity_table not in('venues','events','organizations','marketplace_brands') then continue;end if;$old$;
 new_text:=$new$  if exists(select 1 from public.content_revisions h where h.source_table=r.entity_table and h.source_id=r.entity_id
   and h.actor_kind='human' and h.changed_fields&&array['logo_url']) then
   update public.logo_quality_jobs set reason='human_hold_preserved',updated_at=now() where entity_table=r.entity_table and entity_id=r.entity_id;
   continue;
  end if;
  if r.entity_table not in('venues','events','organizations','marketplace_brands') then continue;end if;$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery history guard changed';end if;
 definition:=replace(definition,old_text,new_text);
 execute definition;
 definition:=pg_get_functiondef('public.claim_event_description_review_repairs(integer)'::regprocedure);
 old_text:=$old$c.item->>'entity_id'=e.id::text$old$;
 new_text:=$new$e.id=case when pg_input_is_valid(c.item->>'entity_id','uuid') then (c.item->>'entity_id')::uuid end$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Recovery claim anchor changed: public.claim_event_description_review_repairs(integer), 0';end if;
 definition:=replace(definition,old_text,new_text);
 execute definition;
 definition:=pg_get_functiondef('public.review_captured_event_source(uuid)'::regprocedure);
 old_text:=$old$and s.payload#>>'{normalized,sourceId}'=s.source_entity_id$old$;
 new_text:=$new$and case when s.source_slug='agendaq' and s.payload#>>'{normalized,sourceId}' is null
   then s.payload#>>'{normalized,metadata,source_id}'=s.source_entity_id
    and s.payload#>>'{raw,slug}'=s.source_entity_id
   else s.payload#>>'{normalized,sourceId}'=s.source_entity_id end$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Captured event identity guard changed';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$when 'agendaq' then s.source_url~'^https://www[.]agendaq[.]fr/'$old$;
 new_text:=$new$when 'agendaq' then s.source_url='https://www.agendaq.fr/fr/agenda/'||s.source_entity_id$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'AgendaQ source URL guard changed';end if;
 execute replace(definition,old_text,new_text);
end $patch$;
