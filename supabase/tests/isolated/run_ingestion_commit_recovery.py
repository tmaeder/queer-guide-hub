#!/usr/bin/env python3
"""Actual batch/stage/finalization SQL under independent PostgreSQL lock holders."""
import ast
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = next((ROOT/'supabase/migrations').glob('*_ingestion_event_news_commit_recovery.sql'))
parsed = ast.parse((ROOT/'supabase/tests/isolated/run_news_commit_slugs.py').read_text())
news_schema = next(ast.literal_eval(n.value) for n in parsed.body if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'schema' for t in n.targets))
news_schema = news_schema.split('insert into ingestion_staging')[0]
bootstrap = r"""
create schema api_private;create schema net;create schema vault;
alter table ingestion_staging add pipeline_run_id uuid,add updated_at timestamptz default now(),add entity_type text,
 add classification_result jsonb,add source_type text;
create table ingestion_events(id bigserial primary key,staging_id uuid,stage text,new_status text,actor text,payload jsonb,created_at timestamptz default now());
create table events(id uuid primary key,writes int default 0);
create table marketplace_listings(id uuid primary key,lgbti_relevance_score numeric,sensitivity_flags jsonb,classified_at timestamptz,updated_at timestamptz);
create table admin_automations(slug text primary key,enabled boolean default true,action jsonb default '{}');
create table api_private.ingestion_domain_controls(domain text primary key,parent_slug text,target_table text,required_flags text[] default '{}',
 stages jsonb,batch_size int default 2,max_batches_per_hour int default 100,hour_start timestamptz default date_trunc('hour',now()),
 claimed_in_hour int default 0,last_claimed_at timestamptz,validation_ids uuid[]);
create table api_private.ingestion_domain_queue(staging_id uuid primary key,domain text,generation int default 1,processed_generation int default 0,
 claimed_generation int default 1,stage_cursor int default 0,attempts int default 0,next_attempt_at timestamptz default now(),enqueued_at timestamptz default now(),
 lease_token uuid,lease_expires_at timestamptz,last_error text,last_summary jsonb);
create table api_private.ingestion_finalization_receipts(lease_token uuid primary key,domain text,staging_ids uuid[],request_hash bytea,result jsonb,finished_at timestamptz default now());
create table api_private.ingestion_domain_dispatch_state(singleton boolean primary key,last_dispatched_at timestamptz);
insert into api_private.ingestion_domain_dispatch_state values(true,null);
create function api_private.ingestion_run_is_live(uuid) returns boolean language sql as $$select false$$;
create function api_private.ingestion_domain_row_ready(s public.ingestion_staging) returns boolean language sql as $$select s.disposition in('pending','approved')$$;
create function public.ingestion_domain_lease_valid(p uuid) returns boolean language sql as $$select exists(select 1 from api_private.ingestion_domain_queue where lease_token=p and lease_expires_at>now())$$;
create function public.merge_gap_value(a text,b text) returns text language sql immutable as $$select coalesce(nullif(btrim(a),''),b,a)$$;
create function public.merge_gap_empty(a jsonb) returns boolean language sql immutable as $$select a is null or a in('null','""','[]','{}')$$;
create function public.merge_gap_changes(text,jsonb,jsonb) returns jsonb language sql immutable as $$select '{}'::jsonb$$;
create table vault.decrypted_secrets(name text,decrypted_secret text);insert into vault.decrypted_secrets values('internal_invoke_secret','scratch-only');
create table public.http_calls(id bigserial primary key);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into public.http_calls default values returning id$$;
create function public.commit_event_staging_item(p uuid,p_actor text) returns table(event_id uuid,action text) language plpgsql as $$
declare s ingestion_staging%rowtype;target uuid;
begin
 select * into s from ingestion_staging where id=p for update;
 if s.normalized_data->>'mode'='ambiguous' then raise exception 'event_city_resolution_refused: ambiguous' using errcode='23514';end if;
 if s.normalized_data->>'mode'='invalid' then raise exception 'unexpected source failure' using errcode='22023';end if;
 target:=(s.normalized_data->>'target')::uuid;
 perform 1 from events where id=target for update;
 update events set writes=writes+1 where id=target;
 update ingestion_staging set disposition='updated',target_record_id=target,processed_at=now() where id=p;
 insert into ingestion_events(staging_id,stage,new_status,actor,payload)values(p,'commit','updated',p_actor,jsonb_build_object('event_id',target));
 return query select target,'updated'::text;
end$$;
"""
with tempfile.TemporaryDirectory(prefix='qg-commit-recovery-') as tmp:
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    subprocess.run([str(PG/'initdb'),'-D',tmp+'/data','-A','trust','--no-locale','--encoding=UTF8'],check=True,stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'),'-D',tmp+'/data','-l',tmp+'/postgres.log','-o',f'-k {tmp} -p {port} -h ""','-w','start'],check=True,stdout=subprocess.DEVNULL)
    cmd = [str(PG/'psql'),'-X','-qAt','-v','ON_ERROR_STOP=1','-h',tmp,'-p',str(port),'postgres']
    def sql(q, fail=False):
        p = subprocess.run(cmd,input=q,text=True,capture_output=True)
        if fail:
            assert p.returncode, 'Expected SQL refusal'
        elif p.returncode:
            raise AssertionError(p.stderr)
        return p.stdout.strip()
    def value(q):return json.loads(sql(q).splitlines()[-1])
    def uid():return str(uuid.uuid4())
    def scoped(ids, domain):
        key='app.ingestion_staging_ids' if domain=='event' else 'matching.news_commit_staging_ids'
        return f"select set_config('{key}','{{{','.join(ids)}}}',false);"
    def event(mode='ok', review='approved'):
        key,target=uid(),uid()
        data=json.dumps({'target':target,'mode':mode})
        sql(f"insert into events(id)values('{target}');insert into ingestion_staging(id,target_table,ai_validation_status,dedup_status,review_status,normalized_data,disposition)values('{key}','events','approved','unique','{review}','{data}','pending');")
        return key,target
    def news(job,review='approved',quality='passed'):
        key=uid();data=json.dumps({'title':'Original publisher title','content':'Original publisher content','source_id':uid(),'url':'https://publisher.test/'+key,'published_at':'2026-11-01T12:00:00Z'})
        enriched=json.dumps({'quality_status':quality,'quality_decision':{'needsManualReview':False}}) if quality else '{}'
        sql(f"insert into ingestion_staging(id,job_id,ai_validation_status,dedup_status,review_status,enrichment_status,normalized_data,enriched_data,raw_data,source_name)values('{key}','{job}','approved','unique','{review}','enriched','{data}','{enriched}','{{}}','public-publisher');")
        return key
    def lease(ids,domain,stage):
        token=uid()
        for key in ids:sql(f"insert into api_private.ingestion_domain_queue(staging_id,domain,stage_cursor,lease_token,lease_expires_at)values('{key}','{domain}',{stage},'{token}',now()+interval '5 minutes')on conflict(staging_id)do update set lease_token=excluded.lease_token,lease_expires_at=excluded.lease_expires_at,stage_cursor=excluded.stage_cursor;")
        return token
    def stage(token,name):return value(f"select run_ingestion_domain_sql_stage('{token}','{name}');")
    def finish(token,stage_index,deferred,summary,error=None):
        encoded=json.dumps(summary).replace("'","''")
        failure='null' if error is None else "'"+error.replace("'","''")+"'"
        return value(f"select finish_ingestion_domain_queue('{token}',{stage_index},{str(deferred).lower()},{failure},{str(deferred).lower()},'{encoded}');")
    def holder(table,key):
        p=subprocess.Popen(cmd+['-c',f"begin;select id from {table} where id='{key}' for update;select pg_sleep(3);rollback;"],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,env={**os.environ,'PGAPPNAME':'commit-recovery-holder'})
        for _ in range(100):
            if sql("select exists(select 1 from pg_stat_activity where application_name='commit-recovery-holder' and wait_event='PgSleep');")=='t':return p
            time.sleep(.01)
        raise AssertionError('Lock holder did not become ready')
    try:
        sql(news_schema+bootstrap)
        for domain,table in [('event','events'),('news','news_articles'),('marketplace','marketplace_listings'),('venue','venues')]:
            stages=json.dumps([{'name':str(i)} for i in range(9 if domain=='marketplace' else 6)])
            sql(f"insert into admin_automations(slug)values('{domain}_ingestion_queue');insert into api_private.ingestion_domain_controls(domain,parent_slug,target_table,stages)values('{domain}','{domain}_ingestion_queue','{table}','{stages}');")
        sql("insert into admin_automations(slug,action)values('ingestion_queue_dispatch','{\"max_wake_requests\":2}');")
        ordering_migration=next((ROOT/'supabase/migrations').glob('*_automation_backlog_blockers.sql')).read_text()
        ordering_patch=re.search(r'DO \$claim_order\$[\s\S]*?\$claim_order\$;',ordering_migration).group()
        terminal_patch=next((ROOT/'supabase/migrations').glob('*_ingestion_terminal_rejection_error_attribution.sql')).read_text()
        migration=MIGRATION.read_text()+ordering_patch+terminal_patch
        sql('begin;'+migration+'commit;')
        names="'commit_event_staging_batch','news_commit_staging_batch','run_ingestion_domain_sql_stage','finish_ingestion_domain_queue','claim_ingestion_domain_queue','dispatch_ingestion_domain_queue'"
        sql(f"revoke all on function news_commit_staging_batch(uuid,uuid,integer)from public;grant execute on function news_commit_staging_batch(uuid,uuid,integer)to service_role;create table acl_before as select oid,proowner,proacl,prosecdef,proconfig from pg_proc where proname in({names});")
        sql('begin;'+migration+'commit;')
        assert sql("select not exists(select 1 from acl_before b join pg_proc p using(oid)where row(b.proowner,b.proacl,b.prosecdef,b.proconfig)is distinct from row(p.proowner,p.proacl,p.prosecdef,p.proconfig));")=='t'
        sql('begin;'+terminal_patch+terminal_patch+'commit;')
        a,at=event();b,bt=event();held,_=event(review='pending_review')
        assert len(value(scoped([a],'event')+"select coalesce(jsonb_agg(to_jsonb(c)),'[]')from commit_event_staging_batch(10)c;"))==1
        assert value(scoped([],'event')+"select coalesce(jsonb_agg(to_jsonb(c)),'[]')from commit_event_staging_batch(10)c;")==[]
        assert sql(f"select writes from events where id='{bt}';")=='0'
        assert sql("select set_config('app.ingestion_staging_ids','',false);set lock_timeout='8s';select count(*)from commit_event_staging_batch(1);show lock_timeout;").splitlines()[-1]=='8s'
        assert sql(f"select disposition from ingestion_staging where id='{held}';")=='pending'
        job=uid();a=news(job);b=news(job);outside=news(uid());review=news(job,'pending_review');unjudged=news(job,quality='');badquality=news(job,quality='review')
        r=value(scoped([a,b,outside,review,unjudged,badquality],'news')+f"select to_jsonb(c)from news_commit_staging_batch('{job}',null,1)c;")
        assert r['inserted']==1 and r['errors']==0
        r=value(scoped([],'news')+f"select to_jsonb(c)from news_commit_staging_batch('{job}',null,10)c;");assert r['inserted']==0
        r=value("select set_config('matching.news_commit_staging_ids','',false);"+f"select to_jsonb(c)from news_commit_staging_batch('{job}',null,10)c;");assert r['inserted']==1
        assert sql(f"select count(*)from ingestion_staging where id in('{outside}','{review}','{unjudged}','{badquality}')and disposition='pending';")=='4'
        print('PASS: scoped/empty/legacy selection, limits, job/review/verdict gates, ACL and caller settings',flush=True)
        for domain in ['event','news']:
            if domain=='event':a,at=event();b,bt=event();call=lambda: value(scoped([a,b],domain)+"select coalesce(jsonb_agg(to_jsonb(c)),'[]')from commit_event_staging_batch(2)c;")
            else:
                job=uid();a=news(job);b=news(job);call=lambda: value(scoped([a,b],domain)+f"select to_jsonb(c)from news_commit_staging_batch('{job}',null,2)c;")
            before=sql(f"select jsonb_agg(to_jsonb(s)order by id)from ingestion_staging s where id in('{a}','{b}');")
            p=holder('ingestion_staging',b);start=time.monotonic();r=call();elapsed=time.monotonic()-start;p.wait(timeout=5)
            details=r if domain=='event' else r['details'];assert len(details)==2 and all(x['action']=='deferred' for x in details)and elapsed<1.5
            assert before==sql(f"select jsonb_agg(to_jsonb(s)order by id)from ingestion_staging s where id in('{a}','{b}');")
        print('PASS: staging contention defers whole scoped selection without partial writes',flush=True)
        for domain in ['event','news']:
            if domain=='event':a,target=event();table='events'
            else:
                job=uid();a=news(job);r=value(scoped([a],'news')+f"select to_jsonb(c)from news_commit_staging_batch('{job}',null,1)c;");target=r['details'][0]['article_id'];table='news_articles';sql(f"update ingestion_staging set disposition='pending'where id='{a}';")
            token=lease([a],domain,5);stage_name='commit' if domain=='event' else 'commit_backlog'
            p=holder(table,target);start=time.monotonic();r=stage(token,stage_name);elapsed=time.monotonic()-start;p.wait(timeout=5)
            assert r['lock_deferred']==1 and r['worker_deferred']==1 and r['items_failed']==0 and elapsed<2.5,r
            assert sql(f"select disposition from ingestion_staging where id='{a}';")=='pending'
            summary={stage_name:r};first=finish(token,5,True,summary);again=finish(token,5,True,summary);assert again['replayed']is True and first['replayed']is False
            state=value(f"select jsonb_build_object('cursor',stage_cursor,'error',last_error,'delay',extract(epoch from next_attempt_at-now()),'processed',processed_generation)from api_private.ingestion_domain_queue where staging_id='{a}';")
            assert state['cursor']==5 and state['error']is None and 20<state['delay']<=31 and state['processed']==0,state
            token=lease([a],domain,5);r=stage(token,stage_name);assert r['items_succeeded']==1 and r['items_failed']==0 and r['lock_deferred']==0,r
            finish(token,0,False,{stage_name:r})
            assert sql(f"select generation=processed_generation and stage_cursor=0 and last_error is null from api_private.ingestion_domain_queue where staging_id='{a}';")=='t'
        print('PASS: canonical lock bounded to one second, 30-second checkpoint, receipt replay and exactly-once retry',flush=True)
        a,target=event('ambiguous');token=lease([a],'event',5);r=stage(token,'commit');assert r['items_rejected']==1 and r['items_failed']==0,r
        finish(token,0,False,{'commit':r});assert sql(f"select disposition='rejected'and error_message like '%event_city_resolution_refused%'from ingestion_staging where id='{a}';")=='t';assert sql(f"select writes from events where id='{target}';")=='0'
        a,_=event('invalid');token=lease([a],'event',5);assert stage(token,'commit')['items_failed']==1
        a,_=event();token=lease([a],'marketplace',2);finish(token,2,True,{'relevance_fresh':{'evidence_deferred':1}})
        assert sql(f"select stage_cursor=2 and last_error is null and next_attempt_at>now()+interval '59 minutes'from api_private.ingestion_domain_queue where staging_id='{a}';")=='t'
        print('PASS: geographic refusal stays rejected, unexpected failures remain failures, evidence deferral stays one hour',flush=True)
        rejected,peer,unexpected,unjudged=[event()[0] for _ in range(4)]
        token=lease([rejected,peer,unexpected,unjudged],'marketplace',2)
        sql(f"update ingestion_staging set target_table='marketplace_listings'where id in('{rejected}','{peer}','{unexpected}','{unjudged}');update ingestion_staging set disposition='rejected',error_message='relevance_negative',classification_result='{{\"lgbti_relevant\":false}}'where id='{rejected}';update ingestion_staging set disposition='rejected',error_message='classifier_database_failure',classification_result='{{\"lgbti_relevant\":false}}'where id='{unexpected}';update ingestion_staging set disposition='rejected',error_message='relevance_negative'where id='{unjudged}';update api_private.ingestion_domain_queue set generation=2 where lease_token='{token}';")
        summary={'relevance_fresh':{'items_failed':1,'rejected':1}}
        failure='relevance_fresh: stage reported failures'
        assert finish(token,2,False,summary,failure)['finished']==4
        assert sql(f"select processed_generation=2 and stage_cursor=0 and last_error is null and last_summary->'relevance_fresh'->>'items_failed'='1'from api_private.ingestion_domain_queue where staging_id='{rejected}';")=='t'
        assert sql(f"select disposition='rejected'and error_message='relevance_negative'from ingestion_staging where id='{rejected}';")=='t'
        assert sql(f"select count(*)from api_private.ingestion_domain_queue where staging_id in('{peer}','{unexpected}','{unjudged}')and last_error='{failure}';")=='3'
        assert sql(f"select processed_generation=0 and stage_cursor=2 from api_private.ingestion_domain_queue where staging_id='{peer}';")=='t'
        assert finish(token,2,False,summary,failure)['replayed']is True
        print('PASS: acknowledged relevance rejection excludes peer error; failed peer, unexpected rejection, absent verdict and receipt replay preserved',flush=True)
        def fresh_claims():
            sql('truncate api_private.ingestion_domain_queue;update api_private.ingestion_domain_controls set claimed_in_hour=0,last_claimed_at=null;')
            for n,(domain,table) in enumerate([('marketplace','marketplace_listings'),('event','events'),('news','news_articles'),('venue','venues')]):
                for i in range(3 if domain=='marketplace' else 1):
                    k=uid();sql(f"insert into ingestion_staging(id,target_table,disposition)values('{k}','{table}','pending');insert into api_private.ingestion_domain_queue(staging_id,domain,enqueued_at)values('{k}','{domain}',now()-interval '{10-n} seconds');")
            sql("update api_private.ingestion_domain_controls set batch_size=case when domain='marketplace'then 3 else 1 end;")
        fresh_claims()
        for _ in range(2):assert value("select coalesce(jsonb_agg(to_jsonb(c)),'[]')from claim_ingestion_domain_queue()c;")
        assert value("select coalesce(jsonb_agg(to_jsonb(c)),'[]')from claim_ingestion_domain_queue()c;")==[]
        fresh_claims();sql("update admin_automations set action='{\"max_active_workers\":3,\"max_wake_requests\":3}'where slug='ingestion_queue_dispatch';")
        claims=[value("select coalesce(jsonb_agg(to_jsonb(c)),'[]')from claim_ingestion_domain_queue()c;")[0]for _ in range(3)]
        assert len({c['domain']for c in claims})==3 and len(next(c for c in claims if c['domain']=='marketplace')['staging_ids'])==2
        assert value("select coalesce(jsonb_agg(to_jsonb(c)),'[]')from claim_ingestion_domain_queue()c;")==[]
        sql("update api_private.ingestion_domain_queue set lease_token=null,lease_expires_at=null;update api_private.ingestion_domain_dispatch_state set last_dispatched_at=null;")
        r=value('select dispatch_ingestion_domain_queue();');assert r['requests_dispatched']==3,r
        print('PASS: default two workers, opt-in third worker, one per domain, unclassified two-record clamp, three bounded wakes',flush=True)
        sql('truncate api_private.ingestion_domain_queue;update api_private.ingestion_domain_controls set claimed_in_hour=0,last_claimed_at=null;')
        oldest,older,newer=uid(),uid(),uid()
        for key,created,queued,classification in [(oldest,0,3,'null'),(older,90,2,"'{}'::jsonb"),(newer,120,1,"'{}'::jsonb")]:
            sql(f"insert into ingestion_staging(id,target_table,disposition,created_at,classification_result)values('{key}','marketplace_listings','pending',now()-interval '{created} days',{classification});insert into api_private.ingestion_domain_queue(staging_id,domain,enqueued_at)values('{key}','marketplace',now()-interval '{queued} hours');")
        mixed=value("select to_jsonb(c)from claim_ingestion_domain_queue()c;")
        assert mixed['staging_ids']==[oldest,older],mixed
        sql(f"update ingestion_staging set classification_result='{{}}'where id='{oldest}';update api_private.ingestion_domain_queue set lease_token=null,lease_expires_at=null;")
        classified=value("select to_jsonb(c)from claim_ingestion_domain_queue()c;")
        assert classified['staging_ids']==[oldest,older,newer],classified
        print('PASS: mixed-cohort FIFO prevents oldest-item starvation while preserving model cap two and classified batch three',flush=True)
        fourth=uid()
        sql(f"insert into ingestion_staging(id,target_table,disposition)values('{fourth}','marketplace_listings','pending');insert into api_private.ingestion_domain_queue(staging_id,domain)values('{fourth}','marketplace');update api_private.ingestion_domain_controls set batch_size=4 where domain='marketplace';update api_private.ingestion_domain_queue set lease_token=null,lease_expires_at=null;")
        mixed_four=value("select to_jsonb(c)from claim_ingestion_domain_queue()c;")
        assert mixed_four['staging_ids']==[oldest,older],mixed_four
        sql(f"update ingestion_staging set classification_result='{{}}'where id='{fourth}';update api_private.ingestion_domain_queue set lease_token=null,lease_expires_at=null;")
        classified_four=value("select to_jsonb(c)from claim_ingestion_domain_queue()c;")
        assert classified_four['staging_ids']==[oldest,older,newer,fourth],classified_four
        print('PASS: classified batch four preserves FIFO; a fourth unclassified row still clamps the entire model cohort to two',flush=True)
    finally:
        subprocess.run([str(PG/'pg_ctl'),'-D',tmp+'/data','-m','immediate','-w','stop'],check=True,stdout=subprocess.DEVNULL)
