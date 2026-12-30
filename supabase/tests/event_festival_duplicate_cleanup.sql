begin;
create function pg_temp.assert_event_identity(a jsonb,b jsonb,want text) returns void language plpgsql as $$
declare got text;
begin
  got:=api_private.event_identity_reason(a,b);
  assert got is not distinct from want, format('%s / %s: expected %s, got %s',a->>'title',b->>'title',want,got);
  got:=api_private.event_identity_reason(b,a);
  assert got is not distinct from want,'Identity matching must be symmetric';
end $$;
do $$
declare
  base jsonb := '{"title":"Beyond Darklands","event_type":"festival","city":"Antwerp","country":"BE","start_date":"2027-02-16T00:00:00Z","end_date":"2027-02-22T00:00:00Z"}';
  other jsonb;
begin
  other:=base || '{"title":"Darklands Antwerp Fetish Festival"}';
  perform pg_temp.assert_event_identity(base,other,'festival_identity_review');
  perform pg_temp.assert_event_identity(base || '{"aliases":["Darklands"]}',other,'festival_identity_range');
  -- Existing merged titles are aliases of the canonical event, across all brands.
  perform pg_temp.assert_event_identity(base || '{"aliases":["Darklands"]}',
    base || '{"title":"Darklands Antwerp After Parties","start_date":"2027-02-18T00:00:00Z","end_date":"2027-02-21T00:00:00Z"}', 'festival_identity_range');
  base:=base || '{"title":"Northern Lights Festival","city":"Oslo","country":"NO"}';
  perform pg_temp.assert_event_identity(base,base || '{"title":"Northern Lights Oslo 2027"}', 'festival_identity_range');
  perform pg_temp.assert_event_identity(base,base || '{"title":"Northern Lights After Parties","start_date":"2027-02-18T00:00:00Z","end_date":"2027-02-21T00:00:00Z"}', 'festival_identity_range');
  perform pg_temp.assert_event_identity(base,base || '{"title":"Southern Lights Festival"}', null);
  perform pg_temp.assert_event_identity(base || '{"aliases":["Southern Lights Festival"]}',base || '{"title":"Southern Lights Festival"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"city":"Bergen"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"country":"SE"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"city":null}',null);
  perform pg_temp.assert_event_identity(base,base || '{"start_date":"2028-02-16T00:00:00Z","end_date":"2028-02-22T00:00:00Z"}',null);
  perform pg_temp.assert_event_identity(base || '{"edition":"2027"}',base || '{"edition":"2028"}',null);
  perform pg_temp.assert_event_identity(base || '{"title":"Northern Lights 2027"}',base || '{"title":"Northern Lights 2028"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"parent_event_id":"10000000-0000-0000-0000-000000000001"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"title":"Northern Lights Pre-Party"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"title":"Northern Lights Concert"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"title":"Northern Lights Presents Aurora"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"title":"Aurora at Northern Lights"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"title":"Northern Lights Aurora Party","start_date":"2027-02-18T20:00:00Z","end_date":"2027-02-19T04:00:00Z"}',null);
  perform pg_temp.assert_event_identity(base,base || '{"start_date":"2027-02-20T00:00:00Z","end_date":"2027-02-26T00:00:00Z"}', 'festival_identity_review');
  perform pg_temp.assert_event_identity(base,base || '{"title":"Northern Festival","start_date":"2027-02-18T00:00:00Z","end_date":"2027-02-21T00:00:00Z"}', 'festival_identity_review');
  perform pg_temp.assert_event_identity(base || '{"title":"Festival"}',base || '{"title":"Gay Festival"}',null);
  perform pg_temp.assert_event_identity(base || '{"title":"Entrainement lutte","event_type":"sports"}',
    base || '{"title":"Entrainement lutte","event_type":"sports","start_date":"2027-02-18T00:00:00Z"}','event_identity_review');
  perform pg_temp.assert_event_identity(base || '{"title":"Week-end spécial braderie","event_type":"social","venue_name":"Shop One"}',
    base || '{"title":"Week-end spécial braderie","event_type":"fetish","venue_name":"Shop Two"}','event_identity_review');
  perform pg_temp.assert_event_identity(base || '{"title":"Oslo Pride"}',base || '{"title":"Aurora Pride"}',null);
  perform pg_temp.assert_event_identity(base || '{"title":"Oslo Black Pride","aliases":["Pride"]}',base || '{"title":"Oslo Pride"}',null);
  -- Works for ordinary events too: punctuation, reordered words, and city qualifiers.
  base:=base || '{"title":"Aurora: Live in Oslo","start_date":"2027-02-18T20:00:00Z","end_date":"2027-02-18T22:00:00Z"}';
  perform pg_temp.assert_event_identity(base,base || '{"title":"Live in Aurora"}', 'event_identity_instant');
  perform pg_temp.assert_event_identity(base,base || '{"start_date":"2027-02-18T22:00:00Z"}',null);
  assert api_private.event_identity_conflicts(base,base || '{"start_date":"2027-02-18T22:00:00Z"}'),'Legacy venue scores cannot override different showtimes';
  assert api_private.event_identity_conflicts(base || '{"edition":"2027"}',base || '{"edition":"2028"}'),'Legacy candidates must respect editions';
  perform pg_temp.assert_event_identity(base || '{"venue_name":"Theatre One"}',base || '{"venue_name":"Theatre Two"}', 'event_identity_review');
  base:=base || '{"start_date":"2027-02-18T00:00:00Z","end_date":null}';
  perform pg_temp.assert_event_identity(base,base,'event_identity_review');
  assert not has_function_privilege('anon','public.find_event_identity_candidates(text,timestamptz,uuid,text,numeric,numeric,text,integer,timestamptz,uuid,text,uuid,text)','execute');
  assert not has_function_privilege('authenticated','api_private.event_identity_pairs()','execute');
  assert not has_table_privilege('anon','api_private.event_identity_keys','select');
  assert not has_table_privilege('authenticated','api_private.event_identity_keys','update');
end $$;
-- Exercise invalidation and the packed-key path on a real row, then roll back.
do $$
declare e record; doc jsonb; before_reason text; after_reason text;
begin
  select id,title,city into e from public.events order by id limit 1;
  if not found then return; end if;
  doc:=api_private.event_identity_document(e.id);
  before_reason:=api_private.event_identity_reason(doc,doc);
  after_reason:=api_private.event_identity_reason(doc-'tokens_short'-'tokens_multi'-'identity_keys_short'-'identity_keys_multi',
    doc-'tokens_short'-'tokens_multi'-'identity_keys_short'-'identity_keys_multi');
  assert before_reason is not distinct from after_reason,'Cached and raw identity matching must agree';
  update public.events set title=title||' CacheInvalidation' where id=e.id;
  assert exists(select 1 from api_private.event_identity_keys k where event_id=e.id
    and k.short_tokens=api_private.event_name_tokens(e.title||' CacheInvalidation',e.city,false)), 'Every writer must refresh cached keys';
end $$;
rollback;
