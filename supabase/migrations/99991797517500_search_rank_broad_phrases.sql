-- On broad phrase searches, ranking thousands of full-text matches can
-- exceed the service-role deadline. Keep the same candidates and count, and
-- use title phrase relevance for this case instead of per-document TS and trigram scores.
do $migration$
declare
  function_oid oid := 'api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure;
  definition text := pg_get_functiondef(function_oid);
  old_rank text := 'case when p.eff_q is not null then ts_rank_cd(sd.search_tsv, p.eff_tsquery) else 0 end kw_rank';
  old_similarity text := $sql$case when p.eff_q is not null then similarity(coalesce(sd.title,''),p.eff_q) else 0 end trg$sql$;
  title_rank text := $sql$case when (select enabled from rank_by_title) then
      case when strpos(lower(coalesce(sd.title,'')), lower(p.eff_q)) > 0 then 1 else 0 end
    when p.eff_q is not null then ts_rank_cd(sd.search_tsv, p.eff_tsquery) else 0 end kw_rank$sql$;
  title_similarity text := $sql$case when p.eff_q is not null and not (select enabled from rank_by_title)
    then similarity(coalesce(sd.title,''),p.eff_q) else 0 end trg$sql$;
  broad_phrase text := $sql$rank_by_title as materialized (
  select case when p.dcity is null and p.origin is null
    and ($15 is null or $15 = 'relevance')
    and ($3 is null or cardinality($3) > 1)
    and coalesce($4 - 'include_gated', '{}'::jsonb) = '{}'::jsonb
    and $11 is null and $12 is null and $13 is null and $14 is null
    and p.eff_q ~ '^[[:alnum:]]+( [[:alnum:]]+)+$'
  then exists (select 1 from ftsonly offset 1999 limit 1)
  else false end as enabled from p2 p
),
$sql$;
begin
  if position(broad_phrase in definition) > 0
    and position(title_rank in definition) > 0
    and position(title_similarity in definition) > 0 then
    return;
  end if;

  if position('rank_by_title as' in definition) > 0
    or (length(definition) - length(replace(definition, 'kwonly as materialized', ''))) <> length('kwonly as materialized')
    or (length(definition) - length(replace(definition, old_rank, ''))) <> length(old_rank)
    or (length(definition) - length(replace(definition, old_similarity, ''))) <> length(old_similarity) then
    raise exception 'Expected the current keyword scoring in search_hybrid';
  end if;

  definition := replace(definition, 'kwonly as materialized', broad_phrase || 'kwonly as materialized');
  definition := replace(replace(definition, old_rank, title_rank), old_similarity, title_similarity);
  execute definition;
end
$migration$;
