create or replace function api_private.cms_quality_case_links()
returns table(source_table text,source_id uuid,cases jsonb)
language sql stable security definer set search_path='' as $rules$
 select q.source_table,q.source_id,jsonb_agg(jsonb_build_object(
   'id',c.id,'label',c.item->>'source_label','title',c.item->>'title',
   -- These tasks have dedicated proposal forms. The case summary alone
   -- only offers Skip when the evidence is awaiting manual verification.
   'target',case when c.item->>'queue_type' in ('quality-other','tags','general-review')
       and c.item->>'id' ~ '^[0-9a-fA-F-]{36}$'
     then (c.item->>'queue_type')||':'||(c.item->>'id') end,
   'reason',c.item->>'subtitle') order by c.created_at,c.id)
 from public.admin_review_cases c
 join public.cms_quality q on q.source_id::text=c.item->>'entity_id'
 where c.active and c.id=any(api_private.cms_related_cases(q.source_table,q.source_id))
 group by q.source_table,q.source_id
$rules$;
revoke all on function api_private.cms_quality_case_links() from public,anon;
grant execute on function api_private.cms_quality_case_links() to authenticated;
