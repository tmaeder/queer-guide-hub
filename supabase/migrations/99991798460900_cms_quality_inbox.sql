begin;
set local lock_timeout='4s';

-- Start with active cases, not the entire content catalogue. Preserve the
-- same entity aliases, role boundaries and case IDs used by the editor.
create index if not exists cms_quality_source_lookup on public.cms_quality ((source_id::text));
create function api_private.cms_quality_case_links()
returns table(source_table text,source_id uuid,cases jsonb)
language sql stable security definer set search_path='' as $rules$
 select q.source_table,q.source_id,jsonb_agg(jsonb_build_object(
   'id',c.id,'label',c.item->>'source_label','title',c.item->>'title',
   'reason',c.item->>'subtitle') order by c.created_at,c.id)
 from public.admin_review_cases c
 join public.cms_quality q on q.source_id::text=c.item->>'entity_id'
 where c.active and c.id=any(api_private.cms_related_cases(q.source_table,q.source_id))
 group by q.source_table,q.source_id
$rules$;
revoke all on function api_private.cms_quality_case_links() from public,anon;
grant execute on function api_private.cms_quality_case_links() to authenticated;

create view public.cms_quality_inbox with (security_invoker=true) as
 select q.source_table,q.source_id,q.record_label,q.version,q.state,q.output,q.checked_at,
        q.decided_at,q.updated_at,l.cases is not null as has_cases,coalesce(l.cases,'[]'::jsonb) as cases
 from public.cms_quality q left join api_private.cms_quality_case_links() l using(source_table,source_id);
revoke all on public.cms_quality_inbox from public,anon;
grant select on public.cms_quality_inbox to authenticated;

-- Both inference clients write the same table. Only discard isolated cosmetic
-- claims. Never change scores, critical issues, human decisions or source data.
create function api_private.cms_quality_rules(src jsonb, audit jsonb)
returns jsonb language plpgsql immutable strict set search_path='' as $rules$
declare kept jsonb; fixes jsonb;
begin
 if jsonb_typeof(audit->'issues') is distinct from 'array' then return audit; end if;
 select coalesce(jsonb_agg(i order by n),'[]') into kept
 from jsonb_array_elements(audit->'issues') with ordinality as a(i,n)
 where not coalesce(i->>'severity' in ('low','medium') and (
   (i->>'field' in ('name','display_name','title') and
     src->>(i->>'field') ~ '[[:lower:]][[:upper:]]' and
     i->>'message' ~* $re$^(name|title|display name)( '[^']+')? (contains|uses|has) (mixed[- ]case( and non-standard capitalization)?|non-standard capitalization)[.]?$$re$)
   or (i->>'field' in ('description','address','name','title') and
     octet_length(src->>(i->>'field'))>length(src->>(i->>'field')) and
     position('�' in src->>(i->>'field'))=0 and
     i->>'message' ~* $re$^(description|address|name|title) contains non-ASCII characters( [(][[:alpha:] ]+[)])?[.]?( Verify encoding is UTF-8 compatible for platform display[.])?$$re$)
   or (i->>'field' in ('start_date','starts_at') and
     src->>(i->>'field') is not null and
     i->>'message' ~* $re$^start date( is set for [0-9-]+, which)? is in the future[.]?( Verify if this event has been rescheduled or if the date is correct[.])?$$re$)
 ),false);
 if kept=audit->'issues' then return audit; end if;
 select coalesce(jsonb_agg(s order by n),'[]') into fixes
 from jsonb_array_elements(coalesce(audit->'suggestions','[]')) with ordinality as b(s,n)
 where exists (select from jsonb_array_elements(kept) i where i->>'field'=s->>'field');
 return audit || jsonb_build_object('issues',kept,'suggestions',fixes);
end $rules$;
revoke all on function api_private.cms_quality_rules(jsonb,jsonb) from public,anon,authenticated;

create function api_private.apply_cms_quality_rules() returns trigger
language plpgsql security definer set search_path='' as $rules$
begin
 new.output:=api_private.cms_quality_rules(new.source,new.output);
 return new;
end $rules$;
revoke all on function api_private.apply_cms_quality_rules() from public,anon,authenticated;
create trigger cms_quality_rules before insert or update of output on public.cms_quality
 for each row when (new.output is not null and new.decision is null and new.protected_revision is null)
 execute function api_private.apply_cms_quality_rules();

update public.cms_quality set output=api_private.cms_quality_rules(source,output),updated_at=now()
 where decision is null and protected_revision is null and output is not null
 and output is distinct from api_private.cms_quality_rules(source,output);
commit;
