-- Reconciliation already uses UUIDs. Use the same lookup before locking
-- proposal cases, retaining exact queue/id matching and global lock order.
begin;
set local lock_timeout = '3s';
set local search_path = '';

create index admin_review_active_record_source_id
 on public.admin_review_cases (((item->>'id')::uuid))
 where active and family='record';

do $patch$
declare
 definition text := pg_get_functiondef(
  'api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb)'::regprocedure);
 anchor text := $old$where c.active and c.family='record' and exists(
  select 1 from jsonb_array_elements(details->'members') member_row$old$;
begin
 if position(anchor in definition)=0 then raise exception 'Review group lock query changed'; end if;
 execute replace(definition,anchor,$new$where c.active and c.family='record'
 and (c.item->>'id')::uuid = any(array(
  select (mbr->>'id')::uuid from jsonb_array_elements(details->'members') mbr
 ))
 and exists(
  select 1 from jsonb_array_elements(details->'members') member_row$new$);
end $patch$;

-- Only visit sources capable of producing the requested group kind.
-- Keep the live entity and exact key checks for newly arrived siblings.
do $patch$
declare
 definition text := pg_get_functiondef('api_private.review_proposal_group_members(jsonb)'::regprocedure);
 anchor text := $old$and s.queue_key in('tags','quality-city','quality-venue','quality-village','quality-personality',
   'quality-marketplace','quality-tag','quality-other','ai-suggestions','tag-enrichment','event-quality','news-quality')$old$;
begin
 if position(anchor in definition)=0 then raise exception 'Review proposal sources changed'; end if;
 execute replace(definition,anchor,$new$and case p_spec->>'kind'
   when 'tags' then s.queue_key='tags'
   when 'findings' then s.queue_key='event-quality'
   when 'translations' then s.queue_key in ('ai-suggestions','tag-enrichment')
   when 'fields' then s.queue_key in ('quality-city','quality-venue','quality-village',
    'quality-personality','quality-marketplace','quality-tag','quality-other','tag-enrichment')
   else false end$new$);
end $patch$;
commit;
