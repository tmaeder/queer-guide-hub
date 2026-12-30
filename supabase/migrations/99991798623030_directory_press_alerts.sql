-- Queue possible domain changes and press leads for review, never close from these signals.
do $patch$
declare src text:=pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure);
 anchor text:='  ), candidates as materialized (';
 addition text:=$sql$
    union all
    select d.kind,d.entity_id,'Possible unrelated website',s.website
    from public.directory_social_checks d join api_private.directory_social_scope s using(kind,entity_id)
    where d.evidence->>'website'='possible_repurposing' and d.evidence->>'checked_url'=s.website
      and d.checked_at>now()-interval '30 days'
    union all
    select d.kind,d.entity_id,'Publisher reports possible closure',a.url
    from public.directory_social_checks d join api_private.directory_social_scope s using(kind,entity_id)
    cross join lateral jsonb_array_elements_text(d.evidence#>'{publisher_search,articles}') u(url)
    join public.news_articles a on a.url=u.url
    where jsonb_array_length(d.evidence#>'{publisher_search,articles}')>0
      and (d.evidence->>'checked_url') is not distinct from s.website
      and a.quality_status='passed' and a.archived_at is null and a.duplicate_of_id is null
      and a.published_at between now()-interval '180 days' and now()
      and length(trim(s.name))>=8 and strpos(lower(a.title),lower(s.name))>0
      and lower(trim(s.name))<>lower(trim(s.city))
      and a.title ~* '\m(closing|closures?|permanently closed|closes|shuts down|farewell|last night|final night|disbands|cierra|cerrado definitivamente|schließt|ferme ses portes|chiude)\M'
$sql$;
begin
 if position(addition in src)>0 then return;end if;
 if position(anchor in src)=0 then raise exception 'Unexpected closure watch';end if;
 execute replace(src,anchor,addition||anchor);
end $patch$;
