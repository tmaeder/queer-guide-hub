do $$begin
 if (select count(*) from search_documents where entity_type='hotel')<>2 then raise exception 'Hotel eligibility'; end if;
 if (select count(*) from search_documents where entity_type='festival')<>2 then raise exception 'Festival eligibility'; end if;
 if (select count(*) from search_documents where entity_type='cultural_node')<>2 then raise exception 'Culture eligibility'; end if;
 if not exists(select 1 from search_documents where slug='approved-noindex') then raise exception 'Approved noindex event missing'; end if;
 if exists(select 1 from search_documents where slug in ('rejected-noindex','completed','app-icon')) then raise exception 'Unpublished entry leaked'; end if;
 if (select seo_indexable from events where slug='approved-noindex') then raise exception 'SEO state changed'; end if;
 if not exists(select 1 from search_documents where slug='gated-hotel' and safety_gated)
 or not exists(select 1 from search_documents where slug='gated-festival' and safety_gated) then raise exception 'Safety gates lost'; end if;
 if exists(select 1 from vector_calls) then raise exception 'Keyword backfill ran vector copy'; end if;
 if not exists(select 1 from pg_trigger where tgname='trg_sd_pull_embedding' and tgenabled='O') then raise exception 'Embedding trigger disabled'; end if;
 if has_function_privilege('anon','public.search_documents_index_hotels(uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.search_documents_index_festivals(uuid)','EXECUTE') then raise exception 'Public indexer permission'; end if;
end$$;

truncate search_reindex_queue;
update events set review_status='rejected' where slug='approved-noindex';
do $$begin if (select count(*) from search_reindex_queue)<>1 then raise exception 'Review status not queued'; end if; end$$;
select search_reindex_drain(1);
do $$begin if exists(select 1 from search_documents where slug='approved-noindex') then raise exception 'Rejected event still searchable'; end if; end$$;

select search_documents_index_marketplace();
truncate search_reindex_queue;
update marketplace_listings set content_rating='sfw';
do $$begin if exists(select 1 from search_reindex_queue) then raise exception 'No-op queued'; end if; end$$;
update marketplace_listings set content_rating='explicit';
do $$begin if exists(select 1 from search_documents where entity_type='marketplace') then raise exception 'Explicit rating waited for queued drain'; end if; end$$;
do $$begin if (select count(*) from search_reindex_queue)<>1 then raise exception 'Content rating not queued'; end if; end$$;
select search_reindex_drain(1);
do $$begin if exists(select 1 from search_documents where entity_type='marketplace') then raise exception 'Explicit product still searchable'; end if; end$$;

-- Exercise the actual production drain, not a copied CASE expression.
insert into search_reindex_queue(entity_type,entity_id) select 'landmark',id from landmarks;
insert into search_reindex_queue(entity_type,entity_id) select 'cultural_node',id from cultural_nodes where slug='freedom-rings';
insert into search_reindex_queue(entity_type,entity_id) select 'hotel',id from hotels where slug='hotel';
insert into search_reindex_queue(entity_type,entity_id) select 'festival',id from festivals where slug='festival';
select search_reindex_drain(4);
do $$begin
 if not exists(select 1 from search_documents where entity_type='landmark')
 or not exists(select 1 from search_documents where slug='freedom-rings')
 or not exists(select 1 from search_documents where slug='hotel')
 or not exists(select 1 from search_documents where slug='festival') then raise exception 'Drain removed searchable content'; end if;
end$$;
insert into search_documents(doc_id,entity_type,entity_id,title)
 values('future:1','future',gen_random_uuid(),'Keep existing');
insert into search_reindex_queue(entity_type,entity_id) select entity_type,entity_id from search_documents where entity_type='future';
select search_reindex_drain(1);
do $$begin if not exists(select 1 from search_documents where entity_type='future') then raise exception 'Unknown type silently deleted'; end if; end$$;

truncate search_reindex_queue;
update hotels set name='Edited hotel' where slug='hotel';
update festivals set listed=false where slug='festival';
select search_reindex_drain(2);
do $$begin
 if not exists(select 1 from search_documents where title='Edited hotel') then raise exception 'Hotel trigger stale'; end if;
 if exists(select 1 from search_documents where slug='festival') then raise exception 'Unlisted festival still searchable'; end if;
end$$;

select search_documents_rebuild();
do $$begin
 if not exists(select 1 from search_documents where entity_type='landmark')
 or not exists(select 1 from search_documents where slug='freedom-rings')
 or not exists(select 1 from search_documents where slug='hotel')
 or not exists(select 1 from search_documents where slug='gated-festival') then raise exception 'Full rebuild dropped supported type'; end if;
end$$;
