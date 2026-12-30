-- Only surface leads for review. Never infer a permanent closure from an article title.
create index if not exists directory_social_articles on public.directory_social_checks(kind,entity_id)
 where jsonb_array_length(evidence#>'{local_sources,articles}')>0;

do $patch$
declare src text:=pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
 anchor text:='  ), candidates as materialized (';
 addition text:=$sql$
    union all
    select d.kind,d.entity_id,'Publisher reports possible closure',a.url
    from public.directory_social_checks d
    join api_private.directory_social_scope s using(kind,entity_id)
    cross join lateral jsonb_array_elements_text(d.evidence#>'{local_sources,articles}') u(url)
    join public.news_articles a on a.url=u.url
    where jsonb_array_length(d.evidence#>'{local_sources,articles}')>0
      and d.evidence->>'checked_url' is not distinct from s.website
      and length(trim(s.name))>=5 and lower(trim(s.name))<>lower(trim(s.city))
      and strpos(lower(a.title),lower(trim(s.name)))>0
      and strpos(lower(a.title),lower(trim(s.city)))>0
      and a.published_at between now()-interval '180 days' and now()
      and a.archived_at is null and a.duplicate_of_id is null and a.quality_status='passed'
      and a.title ~* '\m(closing|permanently closed|closes|shuts down|farewell|last night|final night|disbands|cierra|cerrado definitivamente|schließt|ferme ses portes|chiude)\M'
$sql$;
begin
 if position(addition in src)>0 then return;end if;
 if position(anchor in src)=0 then raise exception 'Unexpected closure watch definition';end if;
 execute replace(src,anchor,addition||anchor);
end $patch$;

-- Stale URLs must be checked afresh, never joined to prior evidence.
update public.directory_social_checks d set due_at=now()-interval '1 day'
from api_private.directory_social_scope s
where s.kind=d.kind and s.entity_id=d.entity_id and d.evidence->>'newsStatus'='unavailable'
 and d.evidence->>'checked_url' is distinct from s.website and d.due_at>now()+interval '10 minutes';
