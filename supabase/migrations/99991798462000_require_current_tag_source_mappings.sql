-- The review inbox must enforce the same mapping requirement as the direct
-- editorial source editor. Do not treat a source excerpt or generic receipt
-- as a mapping to current saved entry prose. Existing sources and decisions
-- are deliberately unchanged.
do $patch$
declare
  v_src text := pg_get_functiondef('api_private.review_tag_sources(uuid,uuid[],text)'::regprocedure);
  v_old text := $old$     and not (coalesce(s.is_public, false)
       or (s.source_type like 'editorial%'
           and coalesce(s.source_url, '') ~ '^https?://'
           and nullif(btrim(s.claim_summary), '') is not null
           and s.rejected_at is null));
  if v_bad is not null then
    raise exception 'These sources cannot support the entry: %. An editorial source needs a web address and a summary of what it supports.', v_bad;$old$;
  v_new text := $new$     and not (
       s.rejected_at is null
       and (
         (coalesce(s.source_type, '') not like 'editorial%' and coalesce(s.is_public, false))
         or (
           s.source_type like 'editorial%'
           and coalesce(s.source_url, '') ~ '^https?://'
           and nullif(btrim(s.claim_summary), '') is not null
           and coalesce(cardinality(s.claim_passages), 0) > 0
           and not exists (
             select 1 from unnest(s.claim_passages) p
             where nullif(btrim(p), '') is null
           )
           and api_private.missing_tag_passage(p_tag_id, s.claim_passages) is null
         )
       )
     );
  if v_bad is not null then
    raise exception 'These sources cannot support the entry: %. Editorial sources need a web address, claim summary and mappings to current saved entry passages; rejected sources never count.', v_bad;$new$;
  v_lock_anchor text := $anchor$  select string_agg(x::text, ', ') into v_bad
    from unnest(v_ids) x$anchor$;
  v_lock text := $lock$  -- Lock the checked receipts so an edit cannot race verification.
  perform s.id from public.tag_sources s
   where s.tag_id = p_tag_id and s.id = any(v_ids)
   order by s.id for update;
$lock$;
begin
  if position('Editorial sources need a web address, claim summary and mappings to current saved entry passages' in v_src) > 0 then
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_old, ''))) / length(v_old) <> 1
     or (length(v_src) - length(replace(v_src, v_lock_anchor, ''))) / length(v_lock_anchor) <> 1 then
    raise exception 'review_tag_sources: exact source gate anchor is no longer present';
  end if;
  execute replace(replace(v_src, v_old, v_new), v_lock_anchor, v_lock || v_lock_anchor);
end
$patch$;
