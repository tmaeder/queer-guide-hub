-- Check oversized publisher copy in overlapping word ranges without losing phrases.
create function api_private.catalogue_tag_long_body_terms(p_body text)
returns table(term text)
language sql stable set search_path='' set work_mem='16MB' as $fn$
  with limits as (
    select greatest(128,max(cardinality(string_to_array(v.term,' ')))) as chunk_size
    from api_private.catalogue_tag_terms v
  ), chunks as (
    select (w.position-1)/limits.chunk_size as part,
      string_agg(w.word,' ' order by w.position) as copy,
      array_agg(distinct w.word) as first_words
    from limits cross join lateral string_to_table(btrim(p_body),' ')
      with ordinality w(word,position)
    group by 1
  ), windows as (
    select c.first_words,' '||c.copy||' '||
      coalesce(lead(c.copy) over(order by c.part)||' ','') as copy
    from chunks c
  )
  select distinct v.term
  from windows w cross join lateral unnest(w.first_words) a(word)
  join api_private.catalogue_tag_terms v on split_part(v.term,' ',1)=a.word
  where strpos(v.term,' ')=0 or strpos(w.copy,' '||v.term||' ')>0
$fn$;

revoke all on function api_private.catalogue_tag_long_body_terms(text) from public,anon,authenticated;

do $patch$
declare
  definition text:=pg_get_functiondef('api_private.check_catalogue_tag_batch(uuid[],text,integer,boolean)'::regprocedure);
  entry text[];
begin
  foreach entry slice 1 in array array[
    array[$old$  with page as materialized ($old$,$new$
  -- Give an oversized news article its own batch, and advance to it without
  -- changing cursor order or treating a shortened page as the end of the sweep.
  if p_entity_ids is null and progress.content_type='news' and batch_limit>1 then
    select greatest(1,coalesce(min(p.position)::int-1,batch_limit)) into batch_limit
    from (
      select row_number() over(order by d.entity_id) as position,octet_length(d.body) as body_bytes
      from api_private.catalogue_tag_batch(progress.content_type,
        coalesce(progress.cursor,'00000000-0000-0000-0000-000000000000'::uuid),batch_limit) d
    ) p where p.body_bytes>65536;
  end if;

  with page as materialized ($new$],
    array[$old$select distinct word from string_to_table(s.title_text||s.body_text,' ') t(word) where word<>''$old$,
      $new$select distinct word
      from string_to_table(s.title_text||case when octet_length(s.body_text)<=65536 then s.body_text else '' end,' ') t(word)
      where word<>''$new$],
    array[$old$    select w.entity_id,v.id,v.term,v.phrase,v.unique_term,v.canonical_name,v.headline_eligible
    from words w join api_private.catalogue_tag_terms v on split_part(v.term,' ',1)=w.word
$old$,$new$    select w.entity_id,v.id,v.term,v.unique_term,v.canonical_name,v.headline_eligible,false as verified_body_term
    from words w join api_private.catalogue_tag_terms v on split_part(v.term,' ',1)=w.word
    union all
    select s.entity_id,v.id,v.term,v.unique_term,v.canonical_name,v.headline_eligible,true
    from (select entity_id,body_text from tokenized where octet_length(body_text)>65536) s
    cross join lateral api_private.catalogue_tag_long_body_terms(s.body_text) written
    join api_private.catalogue_tag_terms v on v.term=written.term
$new$],
    array[$old$where strpos(v.term,' ')=0
      or strpos(s.title_text,' '||v.term||' ')>0 or strpos(s.body_text,' '||v.term||' ')>0$old$,$new$where v.verified_body_term or strpos(v.term,' ')=0 or strpos(s.title_text,' '||v.term||' ')>0
      or case when octet_length(s.body_text)<=65536 then strpos(s.body_text,' '||v.term||' ')>0 else false end$new$]
  ] loop
    if strpos(definition,entry[1])=0 then raise exception 'Catalogue scanner definition changed'; end if;
    definition:=replace(definition,entry[1],entry[2]);
  end loop;
  execute definition;
end $patch$;

-- A dedicated oversized batch can use the next minute without starting
-- another copy of this cron job. Current schedulers and cursors stay in place.
update public.admin_automations a
set action=jsonb_set(a.action,'{command}',to_jsonb(replace(a.action->>'command','30s','65s')))
where a.slug='catalogue_knowledge_tag_check'
  and a.action->>'command'=$job$set statement_timeout='30s'; select api_private.check_catalogue_tags(null,500,false);$job$;

select cron.schedule(a.slug,a.schedule,public.admin_automation_effective_command(a.slug,a.action->>'command'))
from public.admin_automations a
where a.slug='catalogue_knowledge_tag_check' and a.enabled;
