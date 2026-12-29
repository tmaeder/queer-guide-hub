-- TG_TABLE_NAME has type name and C collation. Match the composite primary
-- key's text collation so both columns can constrain the location job lookup.
do $patch$
declare
  def text := pg_get_functiondef('public.enqueue_entity_location()'::regprocedure);
  old_sql constant text := 'j.entity_table=tg_table_name and j.entity_id=new.id';
  new_sql constant text := 'j.entity_table=(tg_table_name::text collate "default") and j.entity_id=new.id';
begin
  if strpos(def,new_sql)>0 then return; end if;
  if length(def)-length(replace(def,old_sql,''))<>length(old_sql) then
    raise exception 'Unexpected location job lookup';
  end if;
  execute replace(def,old_sql,new_sql);
end
$patch$;

-- After acquiring the ordered locks, use a fresh snapshot to check the common
-- case. A listed, non-ghost city with remaining content needs no writes.
-- Missing, excluded or stale memberships still take the full repair path.
do $patch$
declare
  def text := pg_get_functiondef('api_private.sync_city_visibility_from_content()'::regprocedure);
  anchor constant text := '  for changed_city in';
  fast constant text := $fast$  if cardinality(city_ids) <= 2 and (
    select count(*)
    from api_private.cities_eligible_for_directory(city_ids) as eligible(id)
    join api_private.cities_directory_members m on m.city_id = eligible.id and m.listed
  ) = cardinality(city_ids) then
    -- Preserve the statement-level city review invalidation even on a no-op.
    insert into api_private.review_inbox_dirty(source_key, transaction_id)
    values ('general-review', pg_current_xact_id()), ('quality-city', pg_current_xact_id())
    on conflict do nothing;
    return null;
  end if;

$fast$;
begin
  if strpos(def,fast)>0 then return; end if;
  if length(def)-length(replace(def,anchor,''))<>length(anchor)
     or strpos(def,'order by c.id' || chr(10) || '  for no key update;')=0 then
    raise exception 'Unexpected city visibility lock or update';
  end if;
  execute replace(def,anchor,fast||anchor);
end
$patch$;
