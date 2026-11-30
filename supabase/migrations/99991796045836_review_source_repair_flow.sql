set local lock_timeout='5s';
alter table public.logo_quality_jobs add column source_repair_attempted_at timestamptz;
create index admin_review_logo_repair_entity on public.admin_review_cases((item->>'entity_table'),(item->>'entity_id'))
 where active and item->>'queue_type'='general-review' and item#>>'{meta,review_type}'='logo_quality';
create index admin_review_event_description_entity on public.admin_review_cases((item->>'entity_id'))
 where active and item->>'queue_type'='event-quality' and item#>>'{meta,issue_code}'='description_cleanup_review';

-- Recovery gets a small, explicit canary budget, independent of ordinary new work.
update public.admin_automations set action=action||jsonb_build_object('source_repair_limit',50)
where slug in('logo_quality_repair','event_description_editorial');

create function public.logo_quality_claim_recovery(p_table text default 'all',p_limit integer default 4)
returns setof public.logo_quality_jobs language plpgsql security definer set search_path='' as $$
declare allowed integer; used integer; r record; token uuid; job public.logo_quality_jobs; current_record jsonb;
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null or p_limit is null or p_limit<=0 then return;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('review-source-repair:v1',5140)) then return;end if;
 select least(10000,greatest(0,(action->>'source_repair_limit')::integer)) into allowed
 from public.admin_automations where slug='logo_quality_repair' and enabled;
 if coalesce(allowed,0)=0 then return;end if;
 select (select count(*) from public.logo_quality_jobs where source_repair_attempted_at is not null)
  +(select count(*) from api_private.event_description_jobs where source_repair_attempted_at is not null) into used;
 if used>=allowed then return;end if;
 for r in
  select j.entity_table,j.entity_id,j.entity_name,j.expected_url,j.expected_website,j.status,c.id case_id,c.fingerprint
  from public.logo_quality_jobs j join public.admin_review_cases c
   on c.active and c.item->>'queue_type'='general-review' and c.item#>>'{meta,review_type}'='logo_quality'
   and c.item->>'entity_id'=j.entity_id::text and c.item->>'entity_table'=j.entity_table
  where (p_table='all' or j.entity_table=p_table) and j.status in('review','quarantined') and j.attempts<3
   and j.source_repair_attempted_at is null
   and j.checked_at<now()-interval '6 hours'
   and (j.expected_website is not null or j.entity_table='venues')
   and (j.reason like 'official_source_unverified:%' or j.reason in
    ('no_qualified_official_logo','unverified_site_icon_or_identity','official_site_unreachable','provider_identity_requires_review'))
   and not exists(select 1 from api_private.review_source_verification_leases busy where busy.case_id=c.id and busy.lease_expires_at>now())
   and not exists(select 1 from public.admin_review_automation_jobs busy where busy.case_id=c.id and busy.status='running' and busy.lease_expires_at>now())
   and not exists(select 1 from public.admin_review_research_jobs busy where busy.case_id=c.id and busy.status='running' and busy.lease_expires_at>now())
   and not exists(select 1 from public.review_queue held where held.entity_id=j.entity_id and held.review_type='logo_quality'
    and (held.resolved_by is not null or coalesce(held.details,'{}') ?| array['manual_hold','manual_review_required','human_reviewed']))
   and not exists(select 1 from public.content_revisions h where h.source_table=j.entity_table and h.source_id=j.entity_id
    and h.actor_kind='human' and h.changed_fields&&array['logo_url'])
  order by (j.reason='official_source_unverified: no_wordpress_media_declaration') desc,md5(j.entity_id::text),j.entity_table
  limit least(4,p_limit,allowed-used) for update of j,c skip locked
 loop
  if r.entity_table not in('venues','events','organizations','marketplace_brands') then continue;end if;
  execute format('select to_jsonb(entity) from public.%I entity where id=$1 for update',r.entity_table) into current_record using r.entity_id;
  if current_record is null or current_record->>'duplicate_of_id' is not null or current_record->>'closed_at' is not null
   or current_record->>'website' is distinct from r.expected_website
   or coalesce(current_record->>'name',current_record->>'title',current_record->>'display_name','') is distinct from r.entity_name then
   update public.logo_quality_jobs set status='review',reason='record_changed_before_repair',updated_at=now() where entity_table=r.entity_table and entity_id=r.entity_id;
   continue;
  end if;
  if current_record->>'logo_url' is distinct from r.expected_url then
   if r.status<>'quarantined' or current_record->>'logo_url' is not null or not exists(
    select 1 from public.logo_quality_history h where h.entity_table=r.entity_table and h.entity_id=r.entity_id
     and h.outcome='quarantined' and h.previous_url=r.expected_url and h.replacement_url is null
     and h.previous_website is not distinct from r.expected_website) then
    update public.logo_quality_jobs set status='review',reason='record_changed_before_repair',updated_at=now() where entity_table=r.entity_table and entity_id=r.entity_id;
    continue;
   end if;
  end if;
  if not api_private.try_claim_review_case(r.case_id,r.fingerprint,'source_repair') then continue;end if;
  token:=gen_random_uuid();
  insert into api_private.review_source_verification_leases as lease(case_id,fingerprint,lease_token,lease_expires_at)
   values(r.case_id,r.fingerprint,token,now()+interval '20 minutes')
   on conflict(case_id) do update set fingerprint=excluded.fingerprint,lease_token=excluded.lease_token,lease_expires_at=excluded.lease_expires_at
   where lease.lease_expires_at<=now();
  if not found then continue;end if;
  update public.logo_quality_jobs set status='processing',lease=token,attempts=attempts+1,updated_at=now(),source_repair_attempted_at=now(),expected_url=current_record->>'logo_url',
   evidence=evidence||jsonb_build_object('source_repair',jsonb_build_object('version',1,'case_id',r.case_id,
    'fingerprint',r.fingerprint,'claimed_at',now(),'prior_reason',reason,'prior_expected_url',r.expected_url))
   where entity_table=r.entity_table and entity_id=r.entity_id returning * into job;
  return next job;
 end loop;
end $$;
revoke all on function public.logo_quality_claim_recovery(text,integer) from public,anon,authenticated;
grant execute on function public.logo_quality_claim_recovery(text,integer) to service_role;

-- A linked directory is discovery evidence only. The worker must still fetch the
-- candidate business site and pass the ordinary brand, locality and asset gates.
create function public.logo_quality_repair_sources(p_table text,p_id uuid,p_lease uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null or p_table<>'venues' or not exists(select 1 from public.logo_quality_jobs j
  where j.entity_table=p_table and j.entity_id=p_id and j.lease=p_lease and j.status='processing') then return '[]';end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') into result from (
  select s.payload#>>'{normalized,contacts,website}' website,s.id source_id,s.source_url,s.payload_hash
  from public.venues v join public.venue_sources s on s.venue_id=v.id
  join public.countries co on co.id=v.country_id left join public.cities ci on ci.id=v.city_id
  where v.id=p_id and v.duplicate_of_id is null and v.closed_at is null
   and s.source_slug in('spartacus','agendaq','outxout','gayout','gaybasel')
   and s.source_url~'^https://' and s.payload_hash~'^[0-9a-f]{64}$'
   and case s.source_slug
    when 'spartacus' then s.source_url~'^https://spartacus[.]gayguide[.]travel/(goingout|saunas|hotels)/'
    when 'agendaq' then s.source_url~'^https://www[.]agendaq[.]fr/'
    when 'outxout' then s.source_url~'^https://outxout[.]com/venue/'
    when 'gayout' then s.source_url~'^https://(www[.])?gayout[.]com/'
    when 'gaybasel' then s.source_url~'^https://(www[.])?gaybasel[.]org/locations/' else false end
   and public.city_canonical_key(s.payload#>>'{normalized,name}')=public.city_canonical_key(v.name)
   and upper(coalesce(s.payload#>>'{normalized,location,country_code}',s.payload#>>'{normalized,location,country}'))=co.code
   and public.city_canonical_key(s.payload#>>'{normalized,location,city}') in(public.city_canonical_key(v.city),public.city_canonical_key(ci.name))
   and s.payload#>>'{normalized,contacts,website}'~'^https?://'
   and (nullif(btrim(v.address),'') is not null and public.city_canonical_key(s.payload#>>'{normalized,location,address}')=public.city_canonical_key(v.address)
    or case when pg_input_is_valid(s.payload#>>'{normalized,location,lat}','numeric')
      and pg_input_is_valid(s.payload#>>'{normalized,location,lng}','numeric')
     then case when (s.payload#>>'{normalized,location,lat}')::numeric between -90 and 90
       and (s.payload#>>'{normalized,location,lng}')::numeric between -180 and 180
      then public.haversine_m(v.latitude,v.longitude,(s.payload#>>'{normalized,location,lat}')::numeric,
       (s.payload#>>'{normalized,location,lng}')::numeric)<=75 else false end else false end)
  order by s.is_primary desc,s.last_seen_at desc nulls last,s.id limit 2
 ) x;
 return result;
end $$;
revoke all on function public.logo_quality_repair_sources(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.logo_quality_repair_sources(text,uuid,uuid) to service_role;

create function public.review_captured_event_source(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null then return null;end if;
 select jsonb_build_object('event_id',e.id,'source_id',s.id,'source_url',s.source_url,'payload_hash',s.payload_hash,
  'source_slug',s.source_slug,'title',e.title,'start_date',e.start_date,
  'text',s.payload#>>'{normalized,description}','observed_at',s.last_seen_at)
 into result from public.events e join public.event_sources s
  on s.event_id=e.id and s.source_slug=e.data_source and s.source_entity_id=e.external_id
 join public.countries co on co.id=e.country_id
 where e.id=p_id and e.duplicate_of_id is null
  and s.source_slug in('gaycities','agendaq','gayout','qcal','siegessaeule','display-magazin','gay-ch','haz-ch','lgbtnetwork','ticketcorner','milchjugend')
  and s.source_url~'^https://' and s.payload_hash~'^[0-9a-f]{64}$' and s.last_seen_at is not null
  and s.payload#>>'{normalized,title}'=e.title
  and s.payload#>>'{normalized,sourceId}'=s.source_entity_id
  and coalesce(s.payload#>>'{raw,jsonLd,name}',s.payload#>>'{raw,name}',s.payload#>>'{raw,title}')=e.title
  and coalesce(s.payload#>>'{raw,jsonLd,description}',s.payload#>>'{raw,description}')=s.payload#>>'{normalized,description}'
  and case s.source_slug
   when 'gaycities' then s.source_url~'^https://[a-z0-9-]+[.]gaycities[.]com/events/' and s.payload#>>'{raw,jsonLd,@type}'='Event' and s.payload#>>'{raw,url}'=s.source_url
   when 'agendaq' then s.source_url~'^https://www[.]agendaq[.]fr/'
   when 'gayout' then s.source_url~'^https://(www[.])?gayout[.]com/' and s.payload#>>'{raw,url}'=s.source_url
   else s.payload#>>'{raw,url}'=s.source_url end
  and coalesce(s.payload#>>'{normalized,metadata,url}',s.payload#>>'{raw,url}')=s.source_url
  and upper(s.payload#>>'{normalized,location,country}')=co.code
  and case when pg_input_is_valid(s.payload#>>'{normalized,start_date}','timestamptz')
   then (s.payload#>>'{normalized,start_date}')::timestamptz=e.start_date else false end
  and case when pg_input_is_valid(coalesce(s.payload#>>'{raw,jsonLd,startDate}',s.payload#>>'{raw,start_date}',s.payload#>>'{raw,start}'),'timestamptz')
   then coalesce(s.payload#>>'{raw,jsonLd,startDate}',s.payload#>>'{raw,start_date}',s.payload#>>'{raw,start}')::timestamptz=e.start_date else false end
  and length(s.payload#>>'{normalized,description}') between 100 and 18000
 order by s.is_primary desc,s.last_seen_at desc,s.id limit 1;
 return result;
end $$;
revoke all on function public.review_captured_event_source(uuid) from public,anon,authenticated;
grant execute on function public.review_captured_event_source(uuid) to service_role;

alter table api_private.event_description_jobs add column source_repair_evidence jsonb;
alter table api_private.event_description_jobs add column source_repair_attempted_at timestamptz;
create function public.claim_event_description_review_repairs(p_limit integer default 1)
returns table(id uuid,title text,description text,content_language text,start_date timestamptz,source_repair_evidence jsonb)
language plpgsql security definer set search_path='' as $$
declare allowed integer; used integer; r record; capture jsonb;token uuid;
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null or p_limit is null or p_limit<=0 then return;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('review-source-repair:v1',5140)) then return;end if;
 select least(10000,greatest(0,(action->>'source_repair_limit')::integer)) into allowed
 from public.admin_automations where slug='event_description_editorial' and enabled;
 if coalesce(allowed,0)=0 then return;end if;
 select (select count(*) from public.logo_quality_jobs where source_repair_attempted_at is not null)
  +(select count(*) from api_private.event_description_jobs where source_repair_attempted_at is not null) into used;
 for r in select e.*,j.issues,j.source_repair_evidence prior_repair,c.id case_id,c.fingerprint from api_private.event_description_jobs j join public.events e on e.id=j.event_id
  join public.admin_review_cases c on c.active and c.item->>'queue_type'='event-quality'
   and c.item->>'entity_id'=e.id::text and c.item#>>'{meta,issue_code}'='description_cleanup_review'
  where j.attempts<3 and j.available_at<=now() and e.duplicate_of_id is null
   and ((j.state='review' and j.source_repair_attempted_at is null and used<allowed
    and j.issues<@array['numeric_fact_changed','contact_removed','invalid_response','editorial_commentary','faithfulness_review','needs_english','verbose_description']
    and cardinality(j.issues)>0)
    or (j.state='editorial' and j.source_repair_evidence is not null))
   and public.review_captured_event_source(e.id)->>'text'=e.description
   and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
    and h.actor_kind='human' and h.changed_fields&&array['description','title','start_date'])
   and not exists(select 1 from public.event_quality_issues held where held.event_id=e.id and held.issue_code='description_cleanup_review'
    and (held.reviewed_by is not null or held.reviewed_at is not null or coalesce(held.evidence,'{}') ?| array['manual_hold','manual_review_required']))
  order by (j.source_repair_evidence is not null) desc,j.updated_at,e.id limit 20 for update of j,e,c skip locked
 loop
  capture:=public.review_captured_event_source(r.id);
  -- Require exact source text. Other cases need a separately verified content repair.
  if capture is null or capture->>'text' is distinct from r.description then continue;end if;
  if not api_private.try_claim_review_case(r.case_id,r.fingerprint,'source_repair') then continue;end if;
  token:=gen_random_uuid();
  insert into api_private.review_source_verification_leases as lease(case_id,fingerprint,lease_token,lease_expires_at)
   values(r.case_id,r.fingerprint,token,now()+interval '20 minutes')
   on conflict(case_id) do update set fingerprint=excluded.fingerprint,lease_token=excluded.lease_token,lease_expires_at=excluded.lease_expires_at
   where lease.lease_expires_at<=now();
  if not found then continue;end if;
  capture:=capture||jsonb_build_object('case_id',r.case_id,'lease_token',token);
  update api_private.event_description_jobs j set state='working',stage='editorial',attempts=j.attempts+1,
   available_at=now()+interval '5 minutes',updated_at=now(),source_repair_attempted_at=coalesce(source_repair_attempted_at,now()),
   source_repair_evidence=capture||jsonb_build_object('version',1,'claimed_at',now(),'prior_issues',to_jsonb(r.issues))
   where j.event_id=r.id;
  id:=r.id;title:=r.title;description:=r.description;content_language:=r.content_language;start_date:=r.start_date;
  source_repair_evidence:=capture;return next;
  return;
 end loop;
end $$;
revoke all on function public.claim_event_description_review_repairs(integer) from public,anon,authenticated;
grant execute on function public.claim_event_description_review_repairs(integer) to service_role;

-- Revalidate mutable human holds and captured provenance in the native writers.
do $$ declare definition text;anchor text;begin
 definition:=pg_get_functiondef('public.logo_quality_finish(text,uuid,uuid,text,text,text,jsonb,boolean)'::regprocedure);
 definition:=replace(definition,'duplicate_id text;','duplicate_id text; repair_record jsonb;');
 anchor:='get diagnostics matched = row_count;';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Logo stale-input guard changed';end if;
 definition:=replace(definition,anchor,anchor||$guard$
 if j.evidence#>>'{source_repair,version}'='1' then
  execute format('select to_jsonb(r) from public.%I r where r.id=$1',j.entity_table) into repair_record using p_id;
 end if;
 if j.evidence#>>'{source_repair,version}'='1' and (matched=0 or duplicate_id is not null
  or current_url is distinct from j.expected_url or current_website is distinct from j.expected_website
  or repair_record->>'closed_at' is not null
  or coalesce(repair_record->>'name',repair_record->>'title',repair_record->>'display_name','') is distinct from j.entity_name) then
  update public.logo_quality_jobs set status='review',reason='record_changed_during_repair',updated_at=now() where entity_table=p_table and entity_id=p_id;
  return 'stale_input';
 end if;
 $guard$);
 anchor:='final_url := case when p_outcome=''repaired''';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Logo writer changed';end if;
 execute replace(definition,anchor,$guard$
 if j.evidence#>>'{source_repair,version}'='1' then
  perform 1 from public.review_queue held where held.entity_id=p_id and held.review_type='logo_quality' for update;
  if not exists(select 1 from public.admin_automations a where a.slug='logo_quality_repair' and a.enabled
   and (a.action->>'source_repair_limit')::integer>0) then
   update public.logo_quality_jobs set status='review',reason='source_repair_paused',updated_at=now() where entity_table=p_table and entity_id=p_id;
   return 'paused';
  end if;
  if exists(select 1 from public.review_queue held where held.entity_id=p_id and held.review_type='logo_quality'
   and (held.resolved_by is not null or coalesce(held.details,'{}') ?| array['manual_hold','manual_review_required','human_reviewed']))
  or exists(select 1 from public.content_revisions h where h.source_table=p_table and h.source_id=p_id
   and h.actor_kind='human' and h.changed_fields&&array['logo_url']) then
   update public.logo_quality_jobs set status='review',reason='human_hold_preserved',updated_at=now() where entity_table=p_table and entity_id=p_id;
   return 'human_hold';
  end if;
  if p_evidence ? 'recovered_from' then
   perform 1 from public.venue_sources s where s.id=(p_evidence#>>'{recovered_from,source_id}')::uuid for share;
   if not public.logo_quality_repair_sources(p_table,p_id,p_lease) @> jsonb_build_array(p_evidence->'recovered_from') then
    update public.logo_quality_jobs set status='retry',reason='source_changed_during_repair',updated_at=now() where entity_table=p_table and entity_id=p_id;
    return 'stale_source';
   end if;
  end if;
 end if;
 $guard$||anchor);

 definition:=pg_get_functiondef('public.apply_event_description_cleanup(jsonb,text)'::regprocedure);
 definition:=replace(definition,'original jsonb;','original jsonb; repair jsonb;');
 anchor:='if original is distinct from p->''expected'' then';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Event writer changed';end if;
 definition:=replace(definition,anchor,$guard$
 select j.source_repair_evidence into repair from api_private.event_description_jobs j where j.event_id=e.id for update;
 if repair is not null then
  perform 1 from public.event_sources s where s.id=(repair->>'source_id')::uuid for share;
  perform 1 from public.event_quality_issues held where held.event_id=e.id and held.issue_code='description_cleanup_review' for update;
  if not exists(select 1 from public.admin_automations a where a.slug='event_description_editorial' and a.enabled
    and (a.action->>'source_repair_limit')::integer>0)
   or public.review_captured_event_source(e.id)->>'payload_hash' is distinct from repair->>'payload_hash'
   or public.review_captured_event_source(e.id)->>'text' is distinct from e.description
   or exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
    and h.actor_kind='human' and h.changed_fields&&array['description','title','start_date'])
   or exists(select 1 from public.event_quality_issues held where held.event_id=e.id and held.issue_code='description_cleanup_review'
    and (held.reviewed_by is not null or held.reviewed_at is not null or coalesce(held.evidence,'{}') ?| array['manual_hold','manual_review_required'])) then
   update api_private.event_description_jobs set state='review',issues=array['source_or_human_hold_changed'],updated_at=now() where event_id=e.id;
   continue;
  end if;
 end if;
 $guard$||anchor);
 anchor:='jsonb_build_object(''description'',p->>''description'',''content_language'',coalesce(p->>''language'',e.content_language))';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Event backup changed';end if;
 execute replace(definition,anchor,anchor||'||case when repair is null then ''{}''::jsonb else jsonb_build_object(''source_repair'',repair) end');

 definition:=pg_get_functiondef('api_private.enqueue_event_description()'::regprocedure);
 anchor:='issues=''{}'',priority=excluded.priority,available_at=now(),updated_at=now();';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Event enqueue changed';end if;
 execute replace(definition,anchor,'issues=''{}'',priority=excluded.priority,available_at=now(),updated_at=now(),source_repair_evidence=null;');

 definition:=pg_get_functiondef('api_private.sync_event_description_review()'::regprocedure);
 anchor:='evidence=excluded.evidence,evidence_hash=excluded.evidence_hash,last_seen_at=now();';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Event review sync changed';end if;
 definition:=replace(definition,anchor,$sync$
  evidence=excluded.evidence,evidence_hash=excluded.evidence_hash,last_seen_at=now()
  where public.event_quality_issues.reviewed_by is null and public.event_quality_issues.reviewed_at is null
   and not coalesce(public.event_quality_issues.evidence,'{}') ?| array['manual_hold','manual_review_required'];
 $sync$);
 anchor:='where event_id=NEW.event_id and issue_code=''description_cleanup_review'' and status=''open'';';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Event review closure changed';end if;
 execute replace(definition,anchor,$sync$
  where event_id=NEW.event_id and issue_code='description_cleanup_review' and status='open'
   and reviewed_by is null and reviewed_at is null and not coalesce(evidence,'{}') ?| array['manual_hold','manual_review_required'];
 $sync$);
end $$;

-- These defects need a capable repair worker; generic rechecks cannot edit an asset or prose.
do $$ declare definition text;anchor text:='where c.active and c.fingerprint = j.fingerprint';begin
 definition:=pg_get_functiondef('public.claim_jev_review_jobs(integer)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Review claim routing changed';end if;
 execute replace(definition,anchor,anchor||$route$
  and not (coalesce(c.item#>>'{meta,review_type}','')='logo_quality'
   and exists(select 1 from public.admin_automations a where a.slug='logo_quality_repair' and a.enabled and (a.action->>'source_repair_limit')::integer>0))
  and not (coalesce(c.item#>>'{meta,issue_code}','')='description_cleanup_review'
   and exists(select 1 from public.admin_automations a where a.slug='event_description_editorial' and a.enabled and (a.action->>'source_repair_limit')::integer>0))
 $route$);
end $$;

-- Extend existing schedules, retaining their cadence, pause switch and registry owner.
do $$ declare r record; v_command text;begin
 for r in select slug,action from public.admin_automations where slug in('logo_quality_repair','event_description_editorial') loop
  v_command:=r.action->>'command';
  if r.slug='logo_quality_repair' then
   v_command:=regexp_replace(v_command,$re$body\s*:=.*?::jsonb$re$,
    $new$body:=jsonb_build_object('table','all','batch_size',4,'source_repair',true)$new$);
  else
   v_command:=replace(v_command,$old$jsonb_build_object('stage','editorial','batch_size',20)$old$,
    $new$jsonb_build_object('stage','editorial','batch_size',20,'source_repair',true)$new$);
  end if;
  if v_command is null or v_command not like '%''source_repair'',true%' then raise exception 'Review repair schedule changed: %',r.slug;end if;
  update public.admin_automations set action=jsonb_set(action,'{command}',to_jsonb(v_command)),updated_at=now() where slug=r.slug;
  perform cron.alter_job(j.jobid,command:=public.admin_automation_effective_command(r.slug,v_command))
   from cron.job j where j.jobname=r.action->>'jobname';
 end loop;
end $$;
