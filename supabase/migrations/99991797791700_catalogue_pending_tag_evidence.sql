-- An imported label under review cannot corroborate itself. Independent
-- headline, programme, and canonical identity evidence still apply.
do $patch$
declare
  definition text:=pg_get_functiondef('api_private.check_catalogue_tags(text,integer,boolean)'::regprocedure);
  before_text constant text:=$before$
        then v.unique_term else v.unique_non_attribute and not v.marketplace_attribute end as eligible
    from structured_labels s join api_private.catalogue_tag_terms v on v.term=s.label
$before$;
  after_text constant text:=$after$
        then v.unique_term else v.unique_non_attribute and not v.marketplace_attribute end
      and not exists (
        select 1 from public.tag_suggestions pending
        where pending.entity_id=s.entity_id and pending.tag_id=v.id and pending.status='pending'
          and pending.entity_type in (progress.content_type,progress.content_type||'s',
            case progress.content_type when 'marketplace' then 'marketplace_listing' when 'group' then 'community_group' end)
      ) as eligible
    from structured_labels s join api_private.catalogue_tag_terms v on v.term=s.label
$after$;
begin
  if strpos(definition,before_text)=0 then raise exception 'Catalogue structured evidence changed'; end if;
  execute replace(definition,before_text,after_text);
end $patch$;
