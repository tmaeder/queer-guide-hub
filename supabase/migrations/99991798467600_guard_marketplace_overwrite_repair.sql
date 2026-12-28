-- Historical repair is separately invoked by staff, never automatic. Capture
-- immutable preconditions at preparation and refuse any stale snapshot instead
-- of overwriting intervening human/source changes. Forward ingestion identity
-- and normal commit guards remain unchanged.
set local lock_timeout='5s';

alter table api_private.marketplace_overwrite_repairs
 add column if not exists overwritten_url text,
 add column if not exists overwritten_price numeric,
 add column if not exists expected_listing_fingerprint text,
 add column if not exists expected_source_id uuid,
 add column if not exists expected_source_fingerprint text,
 add column if not exists expected_currency text,
 add column if not exists overwritten_staging_id uuid,
 add column if not exists expected_staging_fingerprint text,
 add column if not exists restored_listing_fingerprint text,
 add column if not exists error_message text;

create or replace function api_private.marketplace_overwrite_fingerprint(p_value jsonb)
returns text language sql immutable strict set search_path='' as $$
 select encode(sha256(convert_to(p_value::text,'UTF8')),'hex')
$$;
revoke all on function api_private.marketplace_overwrite_fingerprint(jsonb) from public,anon,authenticated;

create or replace function api_private.prepare_marketplace_overwrite_repairs()
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  if not pg_try_advisory_xact_lock(hashtext('marketplace_overwrite_repairs')) then
    return jsonb_build_object('skipped', 'already_running');
  end if;
  if exists (select 1 from api_private.marketplace_overwrite_repairs) then
    return jsonb_build_object('skipped', 'already_prepared');
  end if;
  create temp table _mor_all on commit drop as
  with c as materialized (
    select s.id staging_id, s.target_record_id listing_id, coalesce(s.source_name, s.source_type) src,
           s.source_entity_id eid, s.processed_at,
           api_private.marketplace_overwrite_fingerprint(to_jsonb(s)) staging_fingerprint,
           coalesce(nullif(s.normalized_data->>'name', ''), s.normalized_data->>'title') title,
           coalesce(nullif(s.normalized_data#>>'{metadata,merchant_deep_link}', ''),
                    nullif(s.normalized_data#>>'{metadata,product_url}', ''), s.normalized_data#>>'{urls,0}') url
      from public.ingestion_staging s
     where s.target_table = 'marketplace_listings' and s.disposition = 'committed'
       and s.dedup_status in ('duplicate', 'merge_candidate') and s.dedup_match_id = s.target_record_id
       and s.review_status in ('approved','auto') and s.reviewed_by is null
       and not exists(select 1 from public.admin_review_decisions d where d.queue_key='staging'
        and d.item_id=s.id and d.actor_kind='staff' and d.decision='approve')
       and s.classification_result @> '{"lgbti_relevant":true}'::jsonb)
  select c.*, l.title shown_title, l.external_url shown_url, l.price shown_price,
         api_private.marketplace_overwrite_fingerprint(to_jsonb(l)) listing_fingerprint,
         ms.id own_source_id, api_private.marketplace_overwrite_fingerprint(to_jsonb(ms)) own_source_fingerprint,
         ms.source_url own_url,
         coalesce(ms.raw->>'title', ms.raw->>'name') own_title,
         coalesce(ms.raw#>>'{variants,0,price}', ms.raw#>>'{variants,nodes,0,price,amount}') own_price,
         upper(nullif(btrim(coalesce(ms.raw#>>'{variants,nodes,0,price,currencyCode}',
           ms.raw#>>'{variants,0,currency}',ms.raw->>'currencyCode',ms.raw->>'currency')),'')) own_currency
    from c join public.marketplace_listings l on l.id = c.listing_id
    join public.marketplace_listing_sources ms on ms.source_slug = l.source_type
      and ms.source_entity_id = l.source_entity_id and ms.listing_id=l.id
   where l.source_type = c.src and l.source_entity_id <> c.eid
     and l.status = 'active' and l.duplicate_of_id is null
     and api_private.marketplace_product_verdict(c.src, c.eid, c.url, c.title,
           l.source_type, l.source_entity_id, ms.source_url, coalesce(ms.raw->>'title', ms.raw->>'name')) = 'distinct';

  insert into api_private.marketplace_overwrite_repairs(
    listing_id,kind,title,external_url,price,overwritten_title,overwritten_url,overwritten_price,
    expected_listing_fingerprint,expected_source_id,expected_source_fingerprint,expected_currency,
    overwritten_staging_id,expected_staging_fingerprint)
  select distinct on (a.listing_id) a.listing_id,'restore',a.own_title,a.own_url,
         case when a.own_price ~ '^[0-9]+(\.[0-9]+)?$' then a.own_price::numeric end,a.shown_title,
         a.shown_url,a.shown_price,a.listing_fingerprint,a.own_source_id,a.own_source_fingerprint,a.own_currency,
         a.staging_id,a.staging_fingerprint
    from _mor_all a
   where a.shown_title=a.title
     and api_private.marketplace_url_key(a.shown_url)=api_private.marketplace_url_key(a.url)
   order by a.listing_id,a.processed_at desc;

  insert into api_private.marketplace_overwrite_repairs(listing_id,kind,staging_id,title,external_url,expected_staging_fingerprint)
  select distinct on (a.src,a.eid) a.listing_id,'displaced',a.staging_id,a.title,a.url,a.staging_fingerprint
    from _mor_all a
   where not exists(select 1 from public.marketplace_listings o where o.source_type=a.src and o.source_entity_id=a.eid)
   order by a.src,a.eid,a.processed_at desc;

  return (select jsonb_object_agg(kind,n) from
    (select kind,count(*) n from api_private.marketplace_overwrite_repairs group by kind) x);
end $fn$;

create or replace function api_private.run_marketplace_overwrite_repairs(p_listings integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_listings uuid[]; v_rows uuid[]; v_restored int:=0; v_actions jsonb:='{}'; v_left int;
  r api_private.marketplace_overwrite_repairs%rowtype;
  before_l public.marketplace_listings%rowtype;
  after_l public.marketplace_listings%rowtype;
  receipt public.marketplace_listing_sources%rowtype;
  overwritten public.ingestion_staging%rowtype;
  v_result text;
begin
  if p_listings is null or p_listings not between 1 and 100 then raise exception 'Invalid batch'; end if;
  if not pg_try_advisory_xact_lock(hashtext('marketplace_overwrite_repairs')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  perform set_config('app.actor','migration:marketplace_overwrite_repair',true);

  select array_agg(listing_id) into v_listings from (
    select distinct q.listing_id from api_private.marketplace_overwrite_repairs q
     where q.done_at is null order by q.listing_id limit p_listings) x;
  if v_listings is null then return jsonb_build_object('left',0);end if;
  select array_agg(id) into v_listings from (
    select l.id from public.marketplace_listings l where l.id=any(v_listings) order by l.id for update skip locked) x;
  if v_listings is null then return jsonb_build_object('skipped','locked');end if;

  for r in select q.* from api_private.marketplace_overwrite_repairs q
    where q.listing_id=any(v_listings) and q.kind='restore' and q.done_at is null order by q.listing_id for update
  loop
    v_result:=null;
    select * into before_l from public.marketplace_listings where id=r.listing_id;
    if r.expected_listing_fingerprint is null or r.expected_source_id is null or r.expected_source_fingerprint is null
      or r.overwritten_staging_id is null or r.expected_staging_fingerprint is null then
      v_result:='stale_preparation';
    elsif before_l.status is distinct from 'active' or before_l.duplicate_of_id is not null
      or api_private.marketplace_overwrite_fingerprint(to_jsonb(before_l)) is distinct from r.expected_listing_fingerprint then
      v_result:='changed_since';
    elsif r.price is null or r.expected_currency is null or r.expected_currency!~'^[A-Z]{3}$'
      or upper(before_l.currency) is distinct from r.expected_currency then
      v_result:='needs_price_source';
    elsif nullif(btrim(r.title),'') is null or coalesce(r.external_url,'')!~*'^https?://[^/?#@[:space:]]+'
      or api_private.marketplace_url_key(r.external_url) is null then
      v_result:='needs_original_source';
    else
      select * into receipt from public.marketplace_listing_sources where id=r.expected_source_id for share skip locked;
      if not found then
        -- A locked receipt will be tried later, not mistaken for stale evidence.
        if exists(select 1 from public.marketplace_listing_sources where id=r.expected_source_id) then continue;end if;
        v_result:='source_changed_since';
      elsif receipt.listing_id is distinct from r.listing_id
        or receipt.source_slug is distinct from before_l.source_type
        or receipt.source_entity_id is distinct from before_l.source_entity_id
        or api_private.marketplace_overwrite_fingerprint(to_jsonb(receipt)) is distinct from r.expected_source_fingerprint then
        v_result:='source_changed_since';
      end if;
      if v_result is null then
        select * into overwritten from public.ingestion_staging where id=r.overwritten_staging_id for share skip locked;
        if not found then
          if exists(select 1 from public.ingestion_staging where id=r.overwritten_staging_id) then continue;end if;
          v_result:='staging_changed_since';
        elsif overwritten.reviewed_by is not null
          or api_private.marketplace_overwrite_fingerprint(to_jsonb(overwritten)) is distinct from r.expected_staging_fingerprint
          or exists(select 1 from public.admin_review_decisions d where d.queue_key='staging'
            and d.item_id=r.overwritten_staging_id and d.actor_kind='staff' and d.decision='approve') then
          v_result:='staging_changed_since';
        end if;
      end if;
    end if;
    if v_result is not null then
      update api_private.marketplace_overwrite_repairs q set done_at=now(),result=v_result
      where q.listing_id=r.listing_id and q.kind=r.kind and q.staging_id=r.staging_id;
      continue;
    end if;

    -- Subtransaction: a suppressing/rewrite trigger or postcondition failure
    -- cannot leave a partial repair. Mark only the row actually updated.
    begin
      update public.marketplace_listings l set
        title=r.title,external_url=r.external_url,price=r.price,
        link_health='unchecked',link_checked_at=null,updated_at=now()
      where l.id=r.listing_id and l.status='active' and l.duplicate_of_id is null
        and api_private.marketplace_overwrite_fingerprint(to_jsonb(l))=r.expected_listing_fingerprint
      returning * into after_l;
      if not found then
        v_result:='not_updated';
      else
        -- RETURNING proves a row was updated; re-read after any AFTER triggers.
        select * into after_l from public.marketplace_listings where id=r.listing_id;
        if not found or after_l.title is distinct from r.title or after_l.external_url is distinct from r.external_url
          or after_l.price is distinct from r.price or after_l.currency is distinct from before_l.currency
          or after_l.status is distinct from before_l.status or after_l.duplicate_of_id is distinct from before_l.duplicate_of_id
          or after_l.source_type is distinct from before_l.source_type
          or after_l.source_entity_id is distinct from before_l.source_entity_id
          or after_l.review_status is distinct from before_l.review_status
          or after_l.content_rating is distinct from before_l.content_rating
          or to_jsonb(after_l)->'content_rating_floor' is distinct from to_jsonb(before_l)->'content_rating_floor'
          or to_jsonb(after_l)->'content_rating_override' is distinct from to_jsonb(before_l)->'content_rating_override'
          or to_jsonb(after_l)->'sensitivity_flags' is distinct from to_jsonb(before_l)->'sensitivity_flags'
          or to_jsonb(after_l)->'safety_confidence' is distinct from to_jsonb(before_l)->'safety_confidence' then
          raise exception 'Historical restore postcondition failed';
        end if;
        v_result:='restored';
      end if;
      update api_private.marketplace_overwrite_repairs q set done_at=now(),result=v_result,
        restored_listing_fingerprint=case when v_result='restored' then api_private.marketplace_overwrite_fingerprint(to_jsonb(after_l)) end
      where q.listing_id=r.listing_id and q.kind=r.kind and q.staging_id=r.staging_id;
      if v_result='restored' then v_restored:=v_restored+1;end if;
    exception when others then
      update api_private.marketplace_overwrite_repairs q set done_at=now(),result='restore_failed',error_message=left(sqlerrm,300)
      where q.listing_id=r.listing_id and q.kind=r.kind and q.staging_id=r.staging_id;
    end;
  end loop;

  -- The displaced arm remains on normal commit. Only rows actually reset
  -- under their captured staging snapshot are submitted to that commit.
  perform set_config('app.ingestion_defer_dispatch','on',true);
  with locked as materialized (
    select s.id from public.ingestion_staging s
    join api_private.marketplace_overwrite_repairs q on q.staging_id=s.id
    where q.kind='displaced' and q.done_at is null and q.listing_id=any(v_listings)
      and s.disposition='committed' and q.expected_staging_fingerprint is not null
      and api_private.marketplace_overwrite_fingerprint(to_jsonb(s))=q.expected_staging_fingerprint
      and not exists(select 1 from public.admin_review_decisions d where d.queue_key='staging'
       and d.item_id=s.id and d.actor_kind='staff' and d.decision='approve')
    order by s.id for update of s skip locked
  ), reset as (
    update public.ingestion_staging s set disposition='pending',dedup_status='unique',dedup_match_id=null,
      dedup_match_score=null,target_record_id=null,review_status='approved',payload_hash=null,updated_at=now()
    from locked where s.id=locked.id returning s.id
  ) select array_agg(id) into v_rows from reset;

  if v_rows is not null then
    perform set_config('app.ingestion_staging_ids',v_rows::text,true);
    with done as materialized(select * from public.commit_marketplace_staging_batch(cardinality(v_rows),null)),
    mark as (
      update api_private.marketplace_overwrite_repairs q set done_at=now(),result=d.action
       from done d where q.kind='displaced' and q.done_at is null
         and q.listing_id=any(v_listings) and q.staging_id=any(v_rows) and q.staging_id=d.staging_id
       returning d.action
    ) select coalesce(jsonb_object_agg(action,n),'{}') into v_actions from (select action,count(*) n from mark group by action) x;
    update api_private.marketplace_overwrite_repairs q set done_at=now(),result='not_committed'
     where q.kind='displaced' and q.done_at is null and q.listing_id=any(v_listings) and q.staging_id=any(v_rows);
    perform set_config('app.ingestion_staging_ids','',true);
  end if;
  perform set_config('app.ingestion_defer_dispatch','',true);

  -- Unchanged but locked staging rows remain pending for the next run.
  update api_private.marketplace_overwrite_repairs q set done_at=now(),
    result=case when q.expected_staging_fingerprint is null then 'stale_preparation' else 'changed_since' end
  where q.kind='displaced' and q.done_at is null and q.listing_id=any(v_listings)
    and (q.expected_staging_fingerprint is null or not exists(
      select 1 from public.ingestion_staging s where s.id=q.staging_id and s.disposition='committed'
       and api_private.marketplace_overwrite_fingerprint(to_jsonb(s))=q.expected_staging_fingerprint
       and not exists(select 1 from public.admin_review_decisions d where d.queue_key='staging'
        and d.item_id=s.id and d.actor_kind='staff' and d.decision='approve')));
  select count(distinct listing_id) into v_left from api_private.marketplace_overwrite_repairs where done_at is null;
  return jsonb_build_object('restored',v_restored,'displaced',v_actions,'left',v_left);
end $fn$;

revoke all on function api_private.prepare_marketplace_overwrite_repairs(),
 api_private.run_marketplace_overwrite_repairs(integer) from public,anon,authenticated;
