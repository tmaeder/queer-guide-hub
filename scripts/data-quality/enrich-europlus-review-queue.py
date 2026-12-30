#!/usr/bin/env python3
"""Persist linked-source outcomes and confirmed titles without approving held rows."""
import importlib.util
import argparse
import json
from pathlib import Path
import sys
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('enrich',Path(__file__).with_name('enrich-europlus-calendar.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
args_parser=argparse.ArgumentParser();args_parser.add_argument('--source-ids',type=Path);args=args_parser.parse_args()
plan=json.loads((m.OUT/'verification-plan.json').read_text())
if args.source_ids:
    selected=set(json.loads(args.source_ids.read_text()));plan=[r for r in plan if r['source_id'] in selected]
raw={r['source_id']:r for r in json.loads((m.OUT/'records.json').read_text())}
evidence={m.key_url(e['url']):e for e in json.loads((m.OUT/'linked-evidence.json').read_text())}
local={m.key_url(e['url']):e for f in (m.OUT/'linked-local-evidence').glob('*.json') for e in [json.loads(f.read_text())]}
run=m.database("insert into public.pipeline_runs(pipeline_name,status,started_at,context) values('europlus-linked-source-enrichment','running',now(),'{\"mode\":\"review evidence only\"}'::jsonb) returning id")[0]['id']
try:
    results=[]
    for i in range(0,len(plan),200):
        batch=[]
        for decision in plan[i:i+200]:
            original=raw[decision['source_id']]
            fetches=[{'url':u,'status':evidence.get(m.key_url(u),{}).get('status'),'error':evidence.get(m.key_url(u),{}).get('error')} for u in original['urls']]
            proof={k:decision[k] for k in ('verified','reason','confirmed_title','existing_candidate_id') if k in decision}
            proof['fetches']=fetches
            proof['local_firecrawl_checks']=[{'url':u,'status':local[m.key_url(u)].get('status'),'retrieved_at':local[m.key_url(u)].get('retrieved_at'),
                'sha256':local[m.key_url(u)].get('sha256'),'caption_available':bool(m.source_caption(local[m.key_url(u)])),
                'error':local[m.key_url(u)].get('error')} for u in original['urls'] if m.key_url(u) in local]
            proof['title_proposals']=[{k:p[k] for k in ('title','url','date_mentions','city_mentioned') if k in p} for p in decision.get('title_proposals',[])]
            batch.append({'id':decision['staging_id'],'proof':proof})
        payload=json.dumps(batch,ensure_ascii=False)
        if '$review_sources$' in payload:raise ValueError('Unsafe SQL delimiter')
        result=m.database(f"""with data as(select value r from jsonb_array_elements($review_sources${payload}$review_sources$::jsonb)),
        changed as(update public.ingestion_staging s set pipeline_run_id='{run}',enrichment_status='completed',
        enriched_data=coalesce(s.enriched_data,'{{}}'::jsonb)||jsonb_build_object('linked_source_verification',r->'proof'),
        normalized_data=case when r#>>'{{proof,confirmed_title}}' is not null then coalesce(s.normalized_data,'{{}}'::jsonb)||jsonb_build_object('name',r#>>'{{proof,confirmed_title}}') else s.normalized_data end,
        dedup_status=case when r#>>'{{proof,existing_candidate_id}}' is not null then 'merge_candidate' else s.dedup_status end,
        dedup_match_id=coalesce((r#>>'{{proof,existing_candidate_id}}')::uuid,s.dedup_match_id),
        dedup_match_table=case when r#>>'{{proof,existing_candidate_id}}' is not null then 'events' else s.dedup_match_table end,
        review_notes=r#>>'{{proof,reason}}'
        from data where s.id=(r->>'id')::uuid and s.source_name='{m.SOURCE}' and s.disposition='pending' and s.review_status='pending_review'
        returning s.id,s.enriched_data),
        audit as(insert into public.ingestion_events(staging_id,stage,new_status,actor,payload)
        select id,'enrich','needs_review','europlus-linked-source-verification',enriched_data->'linked_source_verification' from changed returning staging_id)
        select count(*) enriched_review_rows from changed;""")
        results+=result
        if i%1000==0:print('Enrichment progress',min(i+200,len(plan)),'/',len(plan),flush=True)
    (m.OUT/'review-enrichment-receipts.json').write_text(json.dumps(results,indent=2))
    m.database(f"update public.pipeline_runs set status='completed',completed_at=now(),items_total={len(plan)},items_processed={len(plan)},items_succeeded={len(plan)} where id='{run}'")
except Exception:
    m.database(f"update public.pipeline_runs set status='failed',completed_at=now(),error_message='Enrichment interrupted; see local evidence' where id='{run}'")
    raise
