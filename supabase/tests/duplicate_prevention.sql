-- Run against migrated database. Every fixture rolls back.
begin;
set local jit=off;
create function pg_temp.check_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAILED: %',label;end if;end$$;
do $$
declare a jsonb; b jsonb; answer uuid; first_id uuid:=gen_random_uuid();second_id uuid:=gen_random_uuid();city uuid:=gen_random_uuid();fingerprint text;
begin
 a:=jsonb_build_object('id',first_id,'name','Proof Identity Hall','title','Proof Screening','city_id',city,'address','123 Proof Street','country_id',gen_random_uuid(),'start_date','2027-02-18T19:30:00Z','venue_id',gen_random_uuid(),'review_status','approved','data_source','proof-source','external_id','one');
 b:=a||jsonb_build_object('id',second_id,'external_id','two');
 perform pg_temp.check_true(api_private.same_venue_premises(a,b),'same physical premises');
 perform pg_temp.check_true(not api_private.same_venue_premises(a,b||'{"address":"456 Proof Street"}'),'different branch');
 perform pg_temp.check_true(not api_private.same_venue_premises(a||'{"address":"123 Proof Street Suite 1"}',b||'{"address":"123 Proof Street Suite 2"}'),'different suites');
 perform api_private.cache_content_identity('venue',a);
 perform pg_temp.check_true(api_private.resolve_content_identity('venue',b)=first_id,'cross-source canonical resolution');
 perform pg_temp.check_true(api_private.resolve_content_identity('venue',b||'{"address":"456 Proof Street"}') is null,'name alone insufficient');
 perform api_private.cache_content_identity('venue',b||'{"address":"456 Proof Street"}');
 perform pg_temp.check_true(not api_private.venue_pair_auto_eligible(first_id,second_id,'shared_domain'),'shared domain cannot auto merge branches');
 fingerprint:=api_private.dedup_pair_fingerprint('venue',first_id,second_id);
 perform api_private.cache_content_identity('venue',a||'{"quality_score":99}');
 perform pg_temp.check_true(fingerprint=api_private.dedup_pair_fingerprint('venue',first_id,second_id),'rescoring keeps fingerprint');
 perform api_private.cache_content_identity('venue',a||'{"phone":"+41440000001"}');
 perform pg_temp.check_true(fingerprint<>api_private.dedup_pair_fingerprint('venue',first_id,second_id),'identity change changes fingerprint');
 perform pg_temp.check_true(api_private.event_identity_reason(a||jsonb_build_object('parent_event_id',city),b||jsonb_build_object('parent_event_id',city))='event_identity_instant','same-parent duplicate screening');
 perform pg_temp.check_true(api_private.event_identity_reason(a,b)='event_identity_instant','same occurrence');
 perform pg_temp.check_true(api_private.event_identity_reason(a,b||'{"start_date":"2027-02-18T21:30:00Z"}') is null,'different showtimes');
 perform pg_temp.check_true(api_private.event_identity_reason(a,b||jsonb_build_object('parent_event_id',first_id)) is null,'parent-child distinct');
 perform pg_temp.check_true(api_private.event_identity_conflicts(a,b||'{"start_date":"2027-02-18T19:30:00.123Z"}'),'fractional scraper timestamp rejected');
 perform pg_temp.check_true(api_private.event_identity_reason(a,b||'{"title":"Queerfilmfest: Proof Screening"}')='event_verified_alias','explicit film prefix');
 perform pg_temp.check_true(api_private.event_identity_reason(a,b||'{"title":"Proof Screening VIP Package"}') is distinct from 'event_verified_alias','VIP not alias');
 insert into public.dedup_review_queue(id,entity_type,keep_id,drop_id,confidence,reason,status,cluster)
 values(gen_random_uuid(),'venue',first_id,second_id,0.99,'shared_domain','open','{"auto_eligible":false}');
 perform public.run_dedup_review_autoapprove(0.80,200);
 perform pg_temp.check_true(exists(select 1 from public.dedup_review_queue where keep_id=first_id and drop_id=second_id and status='open'),'confidence cannot bypass auto eligibility');
 update public.dedup_review_queue set status='rejected',reviewer_note='bot: insufficient evidence' where keep_id=first_id;
 perform pg_temp.check_true(api_private.dedup_pair_blocked('venue',first_id,second_id),'unchanged machine evidence held');
 perform api_private.cache_content_identity('venue',b||'{"address":"789 Changed Street"}');
 perform pg_temp.check_true(not api_private.dedup_pair_blocked('venue',first_id,second_id),'changed evidence reopens');
 perform pg_temp.check_true(exists(select 1 from public.dedup_review_queue where keep_id=first_id and status='open' and jsonb_array_length(decision_history)>=2),'previous decisions retained');
 update public.dedup_review_queue set status='rejected',reviewer_note='human-distinct: different branches' where keep_id=first_id;
 perform api_private.cache_content_identity('venue',b||'{"address":"123 Proof Street"}');
 perform pg_temp.check_true(api_private.dedup_pair_blocked('venue',first_id,second_id),'human exclusions preserved');
 perform pg_temp.check_true(public.merge_gap_patch('event','{"tags":[],"review_status":"approved"}','{"tags":[],"review_status":"approved"}')='{}'::jsonb,'empty tag union stays array');
 perform pg_temp.check_true(public.merge_gap_patch('event','{"tags":["one"],"review_status":"approved"}','{"tags":["two"],"review_status":"approved"}')->'tags'='["one","two"]'::jsonb,'tag union preserves both');
 perform pg_temp.check_true(not has_function_privilege('anon','api_private.resolve_content_identity(text,jsonb)','EXECUTE'),'private resolver inaccessible');
 perform pg_temp.check_true(not has_table_privilege('authenticated','api_private.content_identity_cache','SELECT'),'private cache inaccessible');
end$$;
select 'duplicate prevention regression passed' result;
rollback;
