-- Public directory visibility parity. No catalogue or review mutations; no changes
-- to directory decisions, existing category/age/safety predicates or roles.
set local lock_timeout = '3s';

-- Owner-only read projection: the anti-join is exactly directory_visible's
-- existing verdict rule, scoped to venue/organization only. This avoids a
-- per-document SECURITY DEFINER call across broad search result sets.
create view api_private.directory_search_documents with (security_invoker=true) as
select sd.* from public.search_documents sd
where sd.entity_type not in ('venue','organization')
   or not exists (
     select 1 from api_private.directory_decisions d
     where d.kind=sd.entity_type and d.entity_id=sd.entity_id and d.verdict<>'supported'
   );
revoke all on api_private.directory_search_documents from public,anon,authenticated,service_role;

-- Direct client reads must intersect, not replace, the existing safety policy.
create policy directory_search_visibility on public.search_documents
as restrictive for select to anon,authenticated
using (entity_type not in ('venue','organization')
       or api_private.directory_visible(entity_type,entity_id));

-- Replace exact, known read/write seams in the existing functions. Strict
-- occurrence guards prevent silently patching a drifted declaration. CREATE OR
-- REPLACE preserves every existing signature, owner, ACL and security setting.
do $directory_search$
declare r record; body text; occurrences integer;
begin
  for r in select * from (values
    ($r$api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 11),
    ($r$api_private.search_facets(text,text[],jsonb,double precision,double precision,double precision,timestamptz,extensions.vector)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 4),
    ($r$api_private.search_autocomplete(text,text[],integer,timestamptz,boolean)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 2),
    ($r$api_private.related_entities(text,uuid,text[],boolean,integer,timestamptz,boolean)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 2),
    ($r$api_private.get_recommendations(extensions.vector,text[],text,double precision,double precision,double precision,uuid[],timestamptz,integer,boolean)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 1),
    ($r$api_private.get_entity_detail(text,uuid,text)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 1),
    ($r$api_private.related_by_tags(text,uuid,integer)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 3),
    ($r$api_private.get_followed_tags_feed(integer,timestamptz)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 1),
    ($r$public.search_detect_city(text)$r$, $r$public.search_documents$r$, $r$api_private.directory_search_documents$r$, 2),
    ($r$api_private.search_autocomplete(text,text[],integer,timestamptz,boolean)$r$, $r$lower(search_documents.title)$r$, $r$lower(directory_search_documents.title)$r$, 1),
    ($r$api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)$r$, $r$where $2 is not null and se.embedding is not null order by se.embedding <=> $2 limit 200$r$, $r$where $2 is not null and se.embedding is not null and exists (select 1 from api_private.directory_search_documents d where d.doc_id=se.doc_id) order by se.embedding <=> $2 limit 200$r$, 1),
    ($r$api_private.search_facets(text,text[],jsonb,double precision,double precision,double precision,timestamptz,extensions.vector)$r$, $r$where p_query_vec is not null and se.embedding is not null$r$, $r$where p_query_vec is not null and se.embedding is not null and exists (select 1 from api_private.directory_search_documents d where d.doc_id=se.doc_id)$r$, 1),
    ($r$api_private.get_trending_entities(text[],text,integer)$r$, $r$SELECT * FROM w_all ORDER BY score DESC$r$, $r$SELECT * FROM w_all WHERE (entity_type not in ('venue','organization') or api_private.directory_visible(entity_type,eid)) ORDER BY score DESC$r$, 1),
    ($r$api_private.list_organizations(text,text,uuid,integer,integer,text)$r$, $r$where o.status = 'active'$r$, $r$where api_private.directory_visible('organization',o.id) and o.status = 'active'$r$, 1),
    ($r$api_private.list_testing_sites(text,uuid,double precision,double precision,integer)$r$, $r$where o.status = 'active'$r$, $r$where api_private.directory_visible('organization',o.id) and o.status = 'active'$r$, 1),
    ($r$api_private.get_venues_by_tag(text[],integer)$r$, $r$WHERE tags && tag_values$r$, $r$WHERE api_private.directory_visible('venue',id) AND tags && tag_values$r$, 1),
    ($r$api_private.get_entity_tag_facets(text,uuid)$r$, $r$WHERE v.id=p_entity_id$r$, $r$WHERE api_private.directory_visible('venue',v.id) AND v.id=p_entity_id$r$, 1),
    ($r$api_private.get_entity_tag_facets(text,uuid)$r$, $r$WHERE o.id=p_entity_id$r$, $r$WHERE api_private.directory_visible('organization',o.id) AND o.id=p_entity_id$r$, 1),
    ($r$public.search_documents_index_venues(uuid)$r$, $r$where v.duplicate_of_id is null$r$, $r$where api_private.directory_visible('venue',v.id) and v.duplicate_of_id is null$r$, 1),
    ($r$public.search_documents_index_organizations(uuid)$r$, $r$where o.status = 'active'$r$, $r$where api_private.directory_visible('organization',o.id) and o.status = 'active'$r$, 1),
    ($r$public.search_documents_index_organizations(uuid)$r$, $r$where v.id = o.primary_venue_id and v.longitude$r$, $r$where v.id = o.primary_venue_id and api_private.directory_visible('venue',v.id) and v.longitude$r$, 1),
    ($r$public.run_org_search_reindex(integer)$r$, $r$where o.status = 'active'$r$, $r$where api_private.directory_visible('organization',o.id) and o.status = 'active'$r$, 1),
    ($r$public.claim_typesense_search_changes()$r$, $r$and d.entity_type <> 'probe'$r$, $r$and (d.entity_type not in ('venue','organization') or api_private.directory_visible(d.entity_type,d.entity_id))
    and d.entity_type <> 'probe'$r$, 1),
    ($r$public.claim_typesense_semantic_changes()$r$, $r$and d.entity_type <> 'probe'$r$, $r$and (d.entity_type not in ('venue','organization') or api_private.directory_visible(d.entity_type,d.entity_id))
    and d.entity_type <> 'probe'$r$, 1)
  ) as patches(signature, before_text, after_text, expected)
  loop
    body := pg_get_functiondef(r.signature::regprocedure);
    occurrences := (length(body) - length(replace(body,r.before_text,''))) / length(r.before_text);
    if occurrences <> r.expected then
      raise exception 'unexpected directory search seam % (% != %)',r.signature,occurrences,r.expected;
    end if;
    execute replace(body,r.before_text,r.after_text);
  end loop;
end $directory_search$;

-- Popularity fallback is read by the search worker with service_role, which
-- bypasses source RLS. Preserve the view's existing score and visibility rules.
do $directory_popular$
declare body text; old_fragment text := 'WHERE NOT venues.safety_gated AND venues.duplicate_of_id IS NULL AND venues.closed_at IS NULL';
begin
  body := pg_get_viewdef('public.v_popular_entities'::regclass,true);
  if (length(body)-length(replace(body,old_fragment,'')))/length(old_fragment) <> 1 then
    raise exception 'unexpected popularity view definition';
  end if;
  execute 'create or replace view public.v_popular_entities with (security_invoker=true) as ' ||
    replace(body,old_fragment,old_fragment||' AND api_private.directory_visible(''venue'', venues.id)');
end $directory_popular$;

-- Future Boolean decision transitions only. Claiming/locking an existing queue
-- row prevents the normal drain from processing an obsolete verdict before
-- commit; if another consumer already holds it, append a fresh receipt. The
-- existing bounded drain coalesces and deletes stale docs when an indexer skips.
-- Neither migration-time backfill nor worker/schedule changes are necessary.
create function api_private.directory_search_reindex() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; i uuid; was_visible boolean; is_visible boolean;
begin
  if tg_op='INSERT' then
    k:=new.kind; i:=new.entity_id;
    was_visible:=true; is_visible:=new.verdict='supported';
    -- An intake decision for a just-created row has no stale document;
    -- existing entity insert/update hooks already enqueue its normal index work.
    if not exists(select 1 from public.search_documents sd where sd.entity_type=k and sd.entity_id=i) then
      return new;
    end if;
  elsif tg_op='DELETE' then
    k:=old.kind; i:=old.entity_id;
    was_visible:=old.verdict='supported'; is_visible:=true;
  else
    k:=new.kind; i:=new.entity_id;
    was_visible:=old.verdict='supported'; is_visible:=new.verdict='supported';
  end if;
  if was_visible is distinct from is_visible then
    begin
      perform 1 from public.search_reindex_queue q
      where q.entity_type=k and q.entity_id=i
      limit 1 for update skip locked;
      if not found then
        insert into public.search_reindex_queue(entity_type,entity_id) values(k,i);
      end if;
    exception when others then
      -- Search maintenance must not veto the independent editorial decision.
      -- All reads and exports enforce the current decision even on queue error.
      raise warning 'directory search reindex enqueue failed for % %: %', k, i, sqlerrm;
    end;
  end if;
  return coalesce(new,old);
end $$;
revoke all on function api_private.directory_search_reindex() from public,anon,authenticated,service_role;
create trigger directory_search_reindex
after insert or delete or update of verdict on api_private.directory_decisions
for each row execute function api_private.directory_search_reindex();
