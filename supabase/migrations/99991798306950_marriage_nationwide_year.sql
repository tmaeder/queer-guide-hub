-- "Same-sex marriage recognized since 2004" stood on every US city: 2004 is Massachusetts, the whole
-- country followed in 2015 (Obergefell v. Hodges, 576 U.S. 644). ILGA lists both years; the import
-- kept only the first. Four countries have two years: US, CA, MX and GB.
--
-- From now on marriage_since is the year for the whole country, and marriage_first_region_since the
-- earlier first region. Safety notes, the rights timeline and the export all read marriage_since.
--
-- The notes are corrected in place, one phrase each. Leaving them to the nightly job would treat the
-- corrected year as a changed law: it recomposes 300 a night, and retracts the note and opens a
-- review for every city below the auto-publish score.

set local statement_timeout='10min';

-- 1. The composer says what the year means.
-- functiondef-assert-ok: the anchor count and the already-patched check must read the same raw source that replace() rewrites and executes.
do $patch$
declare v_src text:=pg_get_functiondef('public.compose_safety_note(jsonb)'::regprocedure);
 v_from text:='same-sex marriage has been recognized since %s'; v_to text:='same-sex marriage has been recognized nationwide since %s';
begin
 if position(v_to in v_src)=0 then
  if (length(v_src)-length(replace(v_src,v_from,'')))/length(v_from)<>1 then raise exception 'Marriage phrase not found exactly once in compose_safety_note';end if;
  execute replace(v_src,v_from,v_to);
 end if;
end $patch$;

create temp table _marriage_years(code text primary key,first_region integer,nationwide integer) on commit drop;
insert into _marriage_years values('US',2004,2015),('CA',2003,2005),('MX',2009,2022),('GB',2014,2020);

-- 2. The countries. Skipped where the year is no longer the first region's.
update public.countries c set lgbti_same_sex_unions=(c.lgbti_same_sex_unions::jsonb
  ||jsonb_build_object('marriage_since',y.nationwide,'marriage_first_region_since',y.first_region))::text
from _marriage_years y
where c.code=y.code and c.lgbti_same_sex_unions ~ '^\s*\{' and c.lgbti_same_sex_unions::jsonb->>'marriage_since'=y.first_region::text;

-- 3. The published notes, with the fingerprint the nightly job compares.
do $notes$
declare n integer; m integer; v_left integer;
begin
 update public.cities c set safety_notes=replace(c.safety_notes,f.wrong,f.correct),
  field_provenance=case when jsonb_typeof(f.p)='object' then c.field_provenance||jsonb_build_object('safety_notes',f.p
   ||case when f.p->>'value' is null then '{}'::jsonb else jsonb_build_object('value',replace(f.p->>'value',f.wrong,f.correct)) end
   ||case when f.p#>>'{facts,marriage_since}'=f.old_fact
      then jsonb_build_object('facts',(f.p->'facts')||jsonb_build_object('marriage_since',f.new_fact)) else '{}'::jsonb end
   ||jsonb_build_object('corrected',jsonb_build_object('by','migration:99991798306950','at',now(),'from',c.safety_notes)))
   else c.field_provenance end
 from (select t.id,t.field_provenance->'safety_notes' p,'recognized since '||y.first_region wrong,
   'recognized nationwide since '||y.nationwide correct,public.safety_fact_norm(y.first_region::text) old_fact,
   public.safety_fact_norm(y.nationwide::text) new_fact
  from _marriage_years y join public.countries co on co.code=y.code join public.cities t on t.country_id=co.id
  where t.safety_notes like '%recognized since '||y.first_region||'%') f
 where f.id=c.id;
 get diagnostics n=row_count;

 -- 4. Proposals that wait for a person carry the same sentence.
 update public.entity_review_queue q set proposed_value=q.proposed_value||jsonb_build_object('value',
  replace(q.proposed_value->>'value','recognized since '||y.first_region,'recognized nationwide since '||y.nationwide))
 from _marriage_years y join public.countries co on co.code=y.code join public.cities t on t.country_id=co.id
 where q.entity_type='city' and q.field='safety_notes' and q.status='open' and q.entity_id=t.id
  and q.proposed_value->>'value' like '%recognized since '||y.first_region||'%';
 get diagnostics m=row_count;
 raise notice 'marriage year: % safety notes and % open proposals corrected',n,m;

 select count(*) into v_left from _marriage_years y join public.countries co on co.code=y.code
  join public.cities t on t.country_id=co.id where t.safety_notes like '%recognized since '||y.first_region||'%';
 if v_left>0 then raise exception '% safety notes still give the first region''s year',v_left;end if;
 select count(*) into v_left from _marriage_years y join public.countries c on c.code=y.code
 where c.lgbti_same_sex_unions ~ '^\s*\{' and c.lgbti_same_sex_unions::jsonb->>'marriage_since'=y.first_region::text;
 if v_left>0 then raise exception '% countries still give the first region''s year',v_left;end if;
end $notes$;
