-- Serialize with native case decisions using the same case -> source -> target
-- lock order. Locale reviews must not go stale when another locale is written.
begin;
set local lock_timeout='5s';

do $patch$
declare d text;
 case_anchor text:=$a$ target_id:=(spec->>'entity_id')::uuid;$a$;
 fingerprint_anchor text:=$a$ fp:=md5(jsonb_build_array(spec,members,target-'updated_at')::text);$a$;
 worklist_anchor text:='WITH search_candidates AS MATERIALIZED (';
 projection_anchor text:=E'\n SELECT (jsonb_populate_record(';
begin
 -- A FROM function expands the composite once; a SELECT .* expansion calls
 -- jsonb_populate_record separately for every column in the worklist snapshot.
 d:=pg_get_viewdef('api_private.admin_review_grouped_worklist'::regclass,true);
 if position(projection_anchor in d)=0 then raise exception 'Grouped projection contract changed';end if;
 execute 'create or replace view api_private.admin_review_grouped_worklist as '||
  left(d,position(projection_anchor in d)-1)||
  ' SELECT record.* FROM projected CROSS JOIN LATERAL jsonb_populate_record(NULL::public.admin_review_case_worklist,row_data) record';
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position(case_anchor in d)=0 then raise exception 'Grouped decision lock contract changed';end if;
 execute replace(d,case_anchor,case_anchor||$a$
 -- Native case decisions acquire their case before their source/target rows.
 -- Take the same locks first, including machine-eligible siblings in this group.
 perform c.id from public.admin_review_cases c
 where c.active and c.family='record' and exists(
  select 1 from jsonb_array_elements(details->'members') member_row
  where c.item->>'queue_type'=member_row->>'queue_type' and c.item->>'id'=member_row->>'id'
 )
 order by c.id for update of c;
$a$);
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.get_admin_review_group_details(uuid)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position(fingerprint_anchor in d)=0 then raise exception 'Grouped review fingerprint contract changed';end if;
 execute replace(d,fingerprint_anchor,$a$
 if spec->>'kind'='translations' and jsonb_typeof(target)='object' then
  select jsonb_object_agg(entry.key,case
   when right(entry.key,5)='_i18n' and jsonb_typeof(entry.value)='object'
    then jsonb_build_object(spec->>'locale',entry.value->(spec->>'locale'))
   else entry.value end)
  into target from jsonb_each(target) entry;
 end if;
$a$||fingerprint_anchor);
 -- A virtual group has no primary-key index. Hydrating each page row must reuse
 -- one grouped snapshot instead of rebuilding all groups once per result.
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position(worklist_anchor in d)=0 or position('api_private.admin_review_grouped_worklist' in d)=0
 then raise exception 'Grouped worklist contract changed';end if;
 d:=replace(d,'api_private.admin_review_grouped_worklist','grouped_snapshot');
 execute replace(d,worklist_anchor,
  'WITH grouped_snapshot AS MATERIALIZED (SELECT * FROM api_private.admin_review_grouped_worklist), search_candidates AS MATERIALIZED (');
end $patch$;
notify pgrst,'reload schema';
commit;
