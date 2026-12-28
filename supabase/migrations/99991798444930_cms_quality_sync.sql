begin;
set local lock_timeout = '3s';

-- One review per saved editorial snapshot. No writes from browser clients.
create table public.cms_quality (
 source_table text not null, source_id uuid not null, version uuid not null default gen_random_uuid(),
 source jsonb not null, protected_revision text, publication_requested boolean not null default false,
 record_label text generated always as (left(coalesce(source->>'title',source->>'name',source->>'display_name',source->>'label',source->>'slug'),140)) stored,
 output jsonb, checked_at timestamptz,
 decision text check (decision in ('approved','changes_requested')),
 decided_by uuid, decided_at timestamptz, requested boolean not null default false,
 attempts integer not null default 0, due_at timestamptz default now(),
 updated_at timestamptz not null default now(),
 state text generated always as (case
   when output is null then case when due_at is null then 'failed' else 'pending' end
   when (output->>'quality_score')::numeric < 50 or output->'issues' @> '[{"severity":"high"}]' then 'blocked'
   when decision='changes_requested' then 'changes_requested'
   when decision='approved' and publication_requested then 'ready'
   when decision='approved' then 'approved'
   when requested or (output->>'quality_score')::numeric < 80 or output->'issues' @> '[{"severity":"medium"}]' then 'review'
   when publication_requested then 'ready' else 'passed' end) stored,
 primary key(source_table,source_id)
);
create index cms_quality_due on public.cms_quality(due_at) where due_at is not null;
create index cms_quality_open on public.cms_quality(updated_at) where state in ('failed','review','blocked','changes_requested','ready');
alter table public.cms_quality enable row level security;
revoke all on public.cms_quality from public,anon,authenticated;
grant select(record_label,source_table,source_id,version,output,checked_at,decision,decided_at,state,updated_at) on public.cms_quality to authenticated;
grant all on public.cms_quality to service_role;
create policy staff_quality on public.cms_quality for select to authenticated using
 ((select api_private.has_any_role_jwt(array['admin','editor','moderator']::public.app_role[])));

create function api_private.quality_snapshot(r jsonb) returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(r)
 where key in ('name','title','display_name','label','slug','description','summary','excerpt','subtitle','body_html','body_json',
 'intro_md','dek','bio','content','start_date','end_date','starts_at','ends_at','website','url','city','country',
 'editorial_hook','opening_hours','location','address','category','city_id','country_id','latitude','longitude','image_url','meta_title','meta_description',
 'date','kind','event_type','description_en','description_de','short_description','text','aliases','landmark_kind','source_path','target','value','source_url','content_type','headline','statement','year')
 and value <> 'null'::jsonb
$$;

create function api_private.sync_quality(t text, r jsonb) returns void language plpgsql set search_path='' as $$
declare s jsonb:=api_private.quality_snapshot(r); issue text; result jsonb;
begin
 if coalesce((r->>'safety_gated')::boolean,false) or t='community_submissions' then
   -- Never send protected records or private submissions to inference.
   s:='{}';
   issue:='Protected record. Check content manually.';
 elsif s='{}' then issue:='No editorial text. Check manually.';
 elsif (r ?| array['title','name','display_name']) and nullif(btrim(coalesce(r->>'title',r->>'name',r->>'display_name')),'') is null then
   issue:='Missing title or name';
 elsif t='events' and (r->>'end_date')::timestamptz < (r->>'start_date')::timestamptz then
   issue:='End precedes start';
 end if;
 if issue is not null then
   result:=jsonb_build_object('quality_score',case when s='{}' then 60 else 0 end,
    'issues',jsonb_build_array(jsonb_build_object('severity',case when s='{}' then 'medium' else 'high' end,
    'field',case when t='events' and issue='End precedes start' then 'end_date' when r?'title' then 'title' else 'name' end,'message',issue)),'suggestions','[]'::jsonb);
 end if;
 insert into public.cms_quality as q(source_table,source_id,source,output,checked_at,due_at,protected_revision)
 values(t,(r->>'id')::uuid,s,result,case when result is not null then now() end,case when result is null then now() end,
 case when s='{}' then md5((api_private.quality_snapshot(r)||jsonb_build_object('data',r->'data'))::text) end)
 on conflict(source_table,source_id) do update set source=excluded.source,protected_revision=excluded.protected_revision,version=excluded.version,
 output=excluded.output,checked_at=excluded.checked_at,due_at=excluded.due_at,attempts=0,
 decision=null,decided_at=null,decided_by=null,updated_at=now()
 where q.source is distinct from excluded.source or q.protected_revision is distinct from excluded.protected_revision or (q.source='{}' and q.output is distinct from excluded.output);
 if array[r->>'review_status',r->>'status',r->>'workflow_state'] && array['pending','review','in_review','under_review','needs_review'] then
  update public.cms_quality set requested=true where source_table=t and source_id=(r->>'id')::uuid and not requested and decision is null;
 end if;
end $$;

create function api_private.quality_live(t text,r jsonb) returns boolean language sql immutable set search_path='' as $$
 select coalesce(case t
 when 'cms_pages' then r->>'workflow_state'='published'
 when 'guides' then r->>'status'='published'
 when 'organizations' then r->>'status'='active'
 when 'events' then r->>'is_public'='true'
 when 'marketplace_brands' then r->>'status'='approved'
 when 'marketplace_listings' then r->>'status'='active' and r->>'archived_at' is null
 when 'personalities' then r->>'visibility'='public' and r->>'review_status' is distinct from 'archived'
 when 'milestones' then r->>'status' not in ('draft','archived')
 when 'cities' then coalesce(r->>'shell_status','') not in ('ghost','merged') and r->>'duplicate_of_id' is null
 when 'countries' then coalesce(r->>'shell_status','') not in ('ghost','merged') and r->>'duplicate_of_id' is null
 when 'queer_villages' then coalesce(r->>'shell_status','') not in ('ghost','merged') and r->>'duplicate_of_id' is null
 when 'unified_tags' then coalesce(r->>'status','') not in ('deprecated','merged')
 when 'venues' then r->>'review_status' is distinct from 'archived' and r->>'duplicate_of_id' is null
 when 'news_articles' then r->>'archived_at' is null
 when 'hotels' then r->>'archived_at' is null
 when 'community_groups' then r->>'archived_at' is null
 else false end,false)
$$;

create function api_private.check_quality(t text,i uuid) returns void language plpgsql set search_path='' as $$
begin
 if not exists(select from public.cms_quality where source_table=t and source_id=i and state in ('passed','approved','ready') for update)
 then raise exception 'Publication paused. Open Quality, check the saved version and resolve outstanding issues.'; end if;
end $$;

create function api_private.track_quality() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb; prior jsonb;
begin
 if tg_op='DELETE' then
  delete from public.cms_quality where source_table=tg_table_name and source_id=old.id;
  return old;
 end if;
 r:=to_jsonb(new);
 if tg_op='UPDATE' then
  prior:=to_jsonb(old);
  if api_private.quality_snapshot(prior)=api_private.quality_snapshot(r)
   and prior->'data' is not distinct from r->'data'
   and prior->'review_status' is not distinct from r->'review_status'
   and prior->'status' is not distinct from r->'status'
   and prior->'workflow_state' is not distinct from r->'workflow_state'
   and prior->'safety_gated' is not distinct from r->'safety_gated'
   and (api_private.quality_live(tg_table_name,prior) or not api_private.quality_live(tg_table_name,r)) then return new; end if;
 end if;
 perform api_private.sync_quality(tg_table_name,r);
 -- Only stage actual inserts. A BEFORE INSERT rewrite would also change EXCLUDED
 -- during upserts and could turn off an existing, live record.
 if tg_op='INSERT' and api_private.quality_live(tg_table_name,r) then
  case tg_table_name
   when 'events' then update public.events set is_public=false where id=new.id;
   when 'cms_pages' then update public.cms_pages set workflow_state='draft' where id=new.id;
   when 'guides' then update public.guides set status='draft' where id=new.id;
   when 'organizations' then update public.organizations set status='draft' where id=new.id;
   when 'personalities' then update public.personalities set visibility='private' where id=new.id;
   when 'marketplace_brands' then update public.marketplace_brands set publication_status='draft',status='pending' where id=new.id;
   when 'marketplace_listings' then update public.marketplace_listings set status='inactive' where id=new.id;
   when 'milestones' then update public.milestones set status='draft' where id=new.id;
   else return new;
  end case;
  update public.cms_quality set publication_requested=true where source_table=tg_table_name and source_id=new.id;
 elsif tg_op='UPDATE' and not api_private.quality_live(tg_table_name,prior) and api_private.quality_live(tg_table_name,r) then
  perform api_private.check_quality(tg_table_name,new.id);
  update public.cms_quality set publication_requested=false where source_table=tg_table_name and source_id=new.id and publication_requested;
 end if;
 return new;
end $$;

do $$
declare t text; cols text;
begin
 foreach t in array array['events','organizations','venues','guides','cms_pages','personalities','news_articles',
 'competitions','festivals','cities','countries','unified_tags','marketplace_listings','marketplace_brands',
 'community_groups','hotels','queer_villages','community_submissions','milestones','redirects',
 'venue_services','event_types','event_amenities','event_services','accessibility_attributes','target_groups',
 'professions','tag_categories','news_categories','marketplace_categories','event_categories','amenities',
 'kink_categories','kink_items','taxonomy_terms','competition_editions','competition_entrants','competition_episodes',
 'competition_episode_results','cultural_nodes','cultural_sources','cultural_variants','cultural_claims','cultural_edges',
 'cultural_assignments','news_sources','cms_landmarks'] loop
 if not exists(select from pg_class where oid=to_regclass('public.'||t) and relkind in ('r','p')) then continue; end if;
 select string_agg(quote_ident(attname),',') into cols from pg_attribute where attrelid=to_regclass('public.'||t)
 and attnum>0 and not attisdropped and (api_private.quality_snapshot(jsonb_build_object(attname,true)) <> '{}'
 or attname in ('id','data','publication_status','shell_status','safety_gated','status','review_status','workflow_state','visibility','archived_at','duplicate_of_id','is_public'));
 execute format('create trigger cms_track_quality after insert or delete or update of %s on public.%I for each row execute function api_private.track_quality()',cols,t);
 end loop;
end $$;

-- Landmarks are edited through a join view.
create function api_private.track_landmark_quality() returns trigger language plpgsql security definer set search_path='' as $$
declare i uuid; r jsonb;
begin
 if tg_table_name='geo_places' then
  if new.place_type is distinct from 'landmark' and old.place_type is distinct from 'landmark' then return null; end if;
  i:=coalesce(new.id,old.id);
 else i:=coalesce(new.place_id,old.place_id); end if;
 select to_jsonb(x) into r from public.cms_landmarks x where x.id=i;
 if r is null then delete from public.cms_quality where source_table='cms_landmarks' and source_id=i;
 else perform api_private.sync_quality('cms_landmarks',r); end if;
 return null;
end $$;
revoke all on function api_private.track_landmark_quality from public,anon,authenticated;
create trigger cms_landmark_quality after insert or update or delete on public.geo_places
 for each row execute function api_private.track_landmark_quality();
create trigger cms_landmark_quality after insert or update or delete on public.geo_landmark_profiles
 for each row execute function api_private.track_landmark_quality();

-- Lazy first check for pre-existing records. Only registered source tables may be read.
create function api_private.cms_quality_action(p_table text,p_id uuid,p_action text,p_version uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
 if auth.uid() is null or not coalesce(api_private.has_any_role_jwt(array['admin','editor','moderator']::public.app_role[]),false)
 then raise exception 'Staff only'; end if;
 if p_action='ensure' then
  if p_table<>'cms_landmarks' and not exists(select from pg_trigger where tgrelid=to_regclass(format('public.%I',p_table)) and tgname='cms_track_quality')
   then raise exception 'Unsupported content type'; end if;
  execute format('select to_jsonb(x) from public.%I x where id=$1',p_table) || case when p_table='cms_landmarks' then '' else ' for share' end into r using p_id;
  if r is null then raise exception 'Record missing'; end if;
  perform api_private.sync_quality(p_table,r);
  return;
 end if;
 if p_action in ('approved','changes_requested') then
  update public.cms_quality set decision=p_action,decided_by=auth.uid(),decided_at=now(),updated_at=now(),requested=false
   where source_table=p_table and source_id=p_id and version=p_version and state='review';
  if found then return; end if;
 end if;
 raise exception 'Review changed. Refresh and check again.';
end $$;
create function public.cms_quality_action(p_table text,p_id uuid,p_action text,p_version uuid default null)
returns void language sql security invoker set search_path='' as $$
 select api_private.cms_quality_action(p_table,p_id,p_action,p_version)
$$;
revoke all on function public.cms_quality_action,api_private.cms_quality_action,api_private.track_quality,api_private.sync_quality,api_private.check_quality,api_private.quality_snapshot,api_private.quality_live from public,anon,authenticated;
grant execute on function public.cms_quality_action,api_private.cms_quality_action to authenticated;

create function api_private.quality_workflow() returns trigger language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
 if new.workflow_state not in ('review','published') or (tg_op='UPDATE' and old.workflow_state=new.workflow_state) then return new; end if;
 if not exists(select from pg_trigger where tgrelid=to_regclass(format('public.%I',new.source_table)) and tgname='cms_track_quality') then return new; end if;
 execute format('select to_jsonb(x) from public.%I x where id=$1 for share',new.source_table) into r using new.source_id;
 if r is null then return new; end if;
 if new.workflow_state='review' then
  perform api_private.sync_quality(new.source_table,r);
  update public.cms_quality set requested=true,decision=null,decided_at=null,decided_by=null,updated_at=now()
   where source_table=new.source_table and source_id=new.source_id;
 elsif (tg_op='UPDATE' or new.published_by is not null) and not api_private.quality_live(new.source_table,r) then
  perform api_private.check_quality(new.source_table,new.source_id);
 end if;
 return new;
end $$;
revoke all on function api_private.quality_workflow from public,anon,authenticated;
create trigger cms_quality_workflow before insert or update of workflow_state on public.cms_content_metadata
 for each row execute function api_private.quality_workflow();

-- Link existing review tasks without exposing admin-only case details.
create index admin_review_active_quality_lookup on public.admin_review_cases
 ((item->>'entity_table'),(item->>'entity_id')) where active;
create function api_private.cms_related_cases(p_table text,p_id uuid)
returns uuid[] language sql stable security definer set search_path='' as $$
 select array(select id from public.admin_review_cases
 where auth.uid() is not null and active and item->>'entity_table'=p_table and item->>'entity_id'=p_id::text
 and case api_private.review_summary_role_key()
  when 'admin' then true when 'moderator' then required_role in ('moderator','editor')
  when 'editor' then required_role='editor' else false end order by created_at)
$$;
create function public.cms_related_cases(p_table text,p_id uuid)
returns uuid[] language sql stable security invoker set search_path='' as $$
 select api_private.cms_related_cases(p_table,p_id)
$$;
revoke all on function public.cms_related_cases,api_private.cms_related_cases from public,anon,authenticated;
grant execute on function public.cms_related_cases,api_private.cms_related_cases to authenticated;

-- Bound background inference. A crashed request releases its lease after five minutes.
create function api_private.run_cms_quality() returns void language plpgsql security definer set search_path='' as $$
declare job record; base text; secret text;
begin
 if not exists(select from public.cms_quality where due_at<=now()) then return; end if;
 select decrypted_secret into base from vault.decrypted_secrets where name='supabase_url';
 select decrypted_secret into secret from vault.decrypted_secrets where name='internal_invoke_secret';
 if base is null or secret is null then raise exception 'Missing internal credentials'; end if;
 for job in select * from public.cms_quality where due_at<=now() order by due_at limit 5 for update skip locked loop
  update public.cms_quality set attempts=attempts+1,due_at=case when attempts<3 then now()+interval '5 minutes' end
   where source_table=job.source_table and source_id=job.source_id;
  if job.attempts<3 then
   perform net.http_post(url:=rtrim(base,'/')||'/functions/v1/cms-ai',
    headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',secret),
    body:=jsonb_build_object('op','quality_review','content_type',job.source_table,'record_id',job.source_id,'version',job.version),
    timeout_milliseconds:=145000);
  end if;
 end loop;
end $$;
revoke all on function api_private.run_cms_quality from public,anon,authenticated;
select cron.schedule('cms_saved_quality','* * * * *','select api_private.run_cms_quality()');
commit;
