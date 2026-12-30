#!/usr/bin/env python3
"""Publish only source-verified Euro+ rows through canonical event commits."""
import argparse
import datetime as dt
import importlib.util
import json
from pathlib import Path
import re
import sys
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('verify',Path(__file__).with_name('verify-europlus-calendar.py'))
v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
m=v.m


def validate(item):
    if not re.fullmatch(r'[0-9a-f-]{36}',item['staging_id']):raise ValueError('invalid staging id')
    if not item['verified']:raise ValueError('unverified publication')
    if item['kind']=='event':
        n=item['normalized']
        if not n.get('name') or len(n['name'])<3 or not n.get('url') or not n.get('city'):raise ValueError('incomplete event identity')
        if not re.fullmatch('[A-Z]{2}',n.get('country','')):raise ValueError('country unverified')
        start=dt.datetime.fromisoformat(n['start_date'].replace('Z','+00:00'))
        if start.tzinfo is None:raise ValueError('start timezone unverified')
        if n.get('end_date') and dt.datetime.fromisoformat(n['end_date'].replace('Z','+00:00'))<start:raise ValueError('date order')
    elif not item.get('country_id') or not item.get('evidence_url') or not item.get('name'):raise ValueError('organization incomplete')


def normalized(item,raw):
    if item['kind']!='event':return None
    n=item['normalized'];name=n['name'];place=n.get('venue_name') or n['city']
    description=f"{name} at {place}. Scheduled for {n['start_date'][:10]} at {n['start_date'][11:16]} local time."
    result={'entityType':'event','sourceId':item['source_id'],'sourceName':m.SOURCE,'name':name,'title':name,
        'description':description,'event_type':n.get('event_type') or ('pride' if raw.get('category')=='pride' else 'fetish'),
        'start_date':n['start_date'],'dates':{'start':n['start_date']},'urls':[n['url']],
        'website':n['url'],'venue_id':n.get('venue_id'),'venue_name':n.get('venue_name'),
        'location':{k:n[k] for k in ('city','country','timezone','address','postal_code','state','lat','lng') if n.get(k) is not None},
        'metadata':{'url':n['url'],'calendar':raw,'verification_method':n['method'],'date_precision':'datetime','adult':n.get('adult',False)}}
    if n.get('evidence_sources'):result['metadata']['evidence_sources']=n['evidence_sources']
    if n.get('end_date'):result['end_date']=n['end_date'];result['dates']['end']=n['end_date']
    if n.get('age_restriction'):result['age_restriction']=n['age_restriction']
    if raw.get('lab'):result['age_restriction']='18+'
    return result


def publication_sql(items,run_id):
    for item in items:validate(item)
    if not re.fullmatch(r'[0-9a-f-]{36}',run_id):raise ValueError('invalid run id')
    payload=json.dumps(items,ensure_ascii=False)
    if '$euro_verified$' in payload:raise ValueError('SQL delimiter in payload')
    return f"""do $apply$
declare r jsonb; s public.ingestion_staging%rowtype; n jsonb; result_id uuid; result_action text; hit_id uuid;
begin
for r in select value from jsonb_array_elements($euro_verified${payload}$euro_verified$::jsonb) loop
begin
 select * into s from public.ingestion_staging where id=(r->>'staging_id')::uuid and source_name='{m.SOURCE}' for update;
 if not found or s.disposition not in ('pending','approved') then continue; end if;
 update public.ingestion_staging set pipeline_run_id='{run_id}',enrichment_status='completed',
 enriched_data=coalesce(enriched_data,'{{}}'::jsonb)||jsonb_build_object('linked_source_verification',r),
 ai_validation_status='approved',ai_confidence_score=0.98,
 ai_validation_result=coalesce(ai_validation_result,'{{}}'::jsonb)||jsonb_build_object('source_verification',r),
 review_status='approved',reviewed_at=now(),review_notes='Verified linked-source identity/date; user authorized publication',
 dedup_status=case when r->>'matched_id' is null then 'unique' else 'matched' end,
 dedup_match_id=(r->>'matched_id')::uuid,dedup_match_table=case when r->>'matched_id' is not null then s.target_table end,
 normalized_data=coalesce(r->'commit_normalized',normalized_data),error_message=null where id=s.id;
 if r->>'kind'='event' then
  n=r->'commit_normalized';
  if r->>'matched_id' is not null then
   select e.id into hit_id from public.events e where e.id=(r->>'matched_id')::uuid and e.duplicate_of_id is null
    and e.country=n#>>'{{location,country}}'
    and regexp_replace(lower(e.title),'[^[:alnum:]]','','g')=regexp_replace(lower(n->>'name'),'[^[:alnum:]]','','g');
   if hit_id is null then raise exception 'Existing event identity changed'; end if;
   insert into public.event_sources(event_id,source_slug,source_entity_id,source_url,payload,payload_hash,confidence,is_primary)
   values(hit_id,'{m.SOURCE}',s.source_entity_id,n#>>'{{metadata,url}}',jsonb_build_object('verification',r),
     encode(extensions.digest(r::text,'sha256'),'hex'),0.98,false) on conflict(source_slug,source_entity_id) do nothing;
  end if;
  select c.event_id,c.action into result_id,result_action from public.commit_event_staging_item(s.id,'europlus-verified-source-import') c;
  update public.events e set
   status=case when e.data_source='{m.SOURCE}' and e.start_date<now() then 'completed' else e.status end,
   age_restriction=case when s.raw_data->>'lab'='true' then coalesce(e.age_restriction,'18+') else coalesce(e.age_restriction,n->>'age_restriction') end,
   field_provenance=jsonb_build_object('title',jsonb_build_object('source',n#>>'{{metadata,url}}','method',r->>'reason','at',now()),
    'start_date',jsonb_build_object('source',n#>>'{{metadata,url}}','precision','minute','at',now()))||coalesce(e.field_provenance,'{{}}'::jsonb)
   where e.id=result_id;
 else
  perform pg_advisory_xact_lock(hashtextextended('europlus-org:'||(r->>'country_id')||':'||lower(r->>'name'),0));
  if r->>'matched_id' is not null then
   select id into result_id from public.organizations where id=(r->>'matched_id')::uuid and duplicate_of_id is null
     and country_id=(r->>'country_id')::uuid and regexp_replace(lower(name),'[^[:alnum:]]','','g')=regexp_replace(lower(r->>'name'),'[^[:alnum:]]','','g');
   if result_id is null then raise exception 'Existing organization identity changed'; end if;
   update public.organizations o set website=coalesce(nullif(o.website,''),r->>'website'),
    social=coalesce(r->'social','{{}}'::jsonb)||coalesce(o.social,'{{}}'::jsonb),
    enrichment_status=coalesce(o.enrichment_status,'{{}}'::jsonb)||jsonb_build_object('europlus_calendar',jsonb_build_object('url',r->>'evidence_url','verified_at',now()))
    where id=result_id;
   result_action:='updated';
  else
   if exists(select 1 from public.organizations where duplicate_of_id is null and country_id=(r->>'country_id')::uuid
     and regexp_replace(lower(name),'[^[:alnum:]]','','g')=regexp_replace(lower(r->>'name'),'[^[:alnum:]]','','g')) then
     raise exception 'New organization now has existing identity; rerun deduplication';
   end if;
   insert into public.organizations(name,slug,country_id,website,social,roles,status,field_provenance,enrichment_status)
   values(r->>'name',r->>'slug',(r->>'country_id')::uuid,r->>'website',coalesce(r->'social','{{}}'::jsonb),array['community'],'active',
    jsonb_build_object('name',jsonb_build_object('source',r->>'evidence_url','calendar',s.raw_data->>'source_url','at',now()),
      'country_id',jsonb_build_object('source',s.raw_data->>'source_url','at',now())),
    jsonb_build_object('europlus_calendar',jsonb_build_object('url',r->>'evidence_url','verified_at',now()))) returning id into result_id;
   result_action:='inserted';
  end if;
  update public.ingestion_staging set disposition=result_action,target_record_id=result_id,processed_at=now() where id=s.id;
  insert into public.ingestion_events(staging_id,stage,old_status,new_status,actor,payload)
   values(s.id,'commit',s.disposition,result_action,'europlus-verified-source-import',jsonb_build_object('organization_id',result_id,'verification',r));
 end if;
exception when others then
 update public.ingestion_staging set pipeline_run_id='{run_id}',ai_validation_status='needs_review',review_status='pending_review',error_message=SQLERRM where id=(r->>'staging_id')::uuid and disposition='pending';
end;
end loop;
end $apply$;
select id,source_entity_id,target_table,disposition,target_record_id,error_message from public.ingestion_staging
where id in(select (value->>'staging_id')::uuid from jsonb_array_elements($euro_verified${payload}$euro_verified$::jsonb));
"""


def prepare():
    plan=json.loads((m.OUT/'verification-plan.json').read_text());raw={r['source_id']:r for r in json.loads((m.OUT/'records.json').read_text())}
    slugs={r['slug'] for r in json.loads((m.OUT/'organizations-snapshot.json').read_text())}
    for item in plan:
        if not item['verified']:continue
        if item['kind']=='event':item['commit_normalized']=normalized(item,raw[item['source_id']])
        else:
            slug=re.sub('[^a-z0-9]+','-',m.unicodedata.normalize('NFKD',item['name']).encode('ascii','ignore').decode().lower()).strip('-') or 'organization'
            slug=slug[:90]+'-'+item['country'].lower()
            if slug in slugs:slug+='-'+item['source_id'][:8]
            item['slug']=slug;slugs.add(slug)
        validate(item)
    (m.OUT/'publication-plan.json').write_text(json.dumps(plan,ensure_ascii=False,indent=2))
    return plan


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--apply',action='store_true');p.add_argument('--test-rollback',action='store_true');args=p.parse_args();plan=prepare();verified=[r for r in plan if r['verified']]
    print(json.dumps({'publication_candidates':len(verified),'existing_matches':sum(bool(r.get('matched_id')) for r in verified)}),flush=True)
    if not (args.apply or args.test_rollback):return
    run=m.database("insert into public.pipeline_runs(pipeline_name,status,started_at,context) values('europlus-verified-source-import','running',now(),'{\"mode\":\"verified source publication\"}'::jsonb) returning id")[0]['id']
    (m.OUT/'publication-run-id.txt').write_text(run)
    try:
        if args.test_rollback:
            sample=[]
            for kind in ('event','organization'):
                candidate=next((r for r in verified if r['kind']==kind and not r.get('matched_id')),None)
                if candidate:sample.append(candidate)
            result=m.database('begin;'+publication_sql(sample,run)+'rollback;');print(json.dumps(result,indent=2),flush=True)
            if any(r.get('error_message') for r in result):raise ValueError('Rollback publication probe failed')
        else:
            receipts=[]
            for i in range(0,len(verified),20):
                result=m.database(publication_sql(verified[i:i+20],run));receipts+=result
                (m.OUT/'publication-receipts.json').write_text(json.dumps(receipts,indent=2));print('Published batch',i//20+1,'rows',len(result),flush=True)
        m.database(f"update public.pipeline_runs set status='completed',completed_at=now(),items_total={len(verified)},items_processed={len(verified)},items_succeeded={len(verified)} where id='{run}'")
    except Exception:
        m.database(f"update public.pipeline_runs set status='failed',completed_at=now(),error_message='Publication interrupted; inspect local receipts' where id='{run}'")
        raise

if __name__=='__main__':main()
