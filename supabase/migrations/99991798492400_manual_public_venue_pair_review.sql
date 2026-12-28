-- Staff-submitted exact public venue pairs enter the existing review queue.
-- This migration does not submit, approve or merge any production record.
create or replace function api_private.assert_manual_venue_pair_admin()
returns void language plpgsql stable security definer set search_path='' as $fn$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles where user_id=auth.uid() and role='admin'
  ) then raise exception 'Admin only' using errcode='42501'; end if;
end $fn$;
revoke all on function api_private.assert_manual_venue_pair_admin() from public,anon,authenticated;

create or replace function api_private.manual_venue_address_key(s text)
returns text language sql immutable set search_path='' as $fn$
  select case when count(*)>=3 and bool_or(token~'[0-9]')
    then string_agg(token,' ' order by token) end
  from regexp_split_to_table(regexp_replace(lower(split_part(coalesce(s,''),',',1)),'[^[:alnum:]]+',' ','g'),'\s+') token
  where token<>''
$fn$;
revoke all on function api_private.manual_venue_address_key(text) from public,anon,authenticated;

-- Only exact, already-public physical business matches. A different city or
-- postcode may be the very data error under review; never use location text
-- alone or confuse a shared premises with a shared business.
create or replace function api_private.manual_venue_pair_snapshot(p_keep_id uuid,p_drop_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare a public.venues%rowtype; b public.venues%rowtype; sources jsonb; revision text; existing_id uuid;
begin
  if p_keep_id is null or p_drop_id is null or p_keep_id=p_drop_id then
    raise exception 'Choose two distinct venues' using errcode='22023'; end if;
  select * into a from public.venues where id=p_keep_id;
  select * into b from public.venues where id=p_drop_id;
  if a.id is null or b.id is null then raise exception 'Selected pair unavailable' using errcode='22023'; end if;
  if a.duplicate_of_id is not null or b.duplicate_of_id is not null
     or a.safety_gated is distinct from false or b.safety_gated is distinct from false
     or a.gated_location_private is distinct from false or b.gated_location_private is distinct from false
     or a.seo_indexable is distinct from true or b.seo_indexable is distinct from true
     or a.review_status is distinct from 'approved' or b.review_status is distinct from 'approved'
     or a.closed_at is not null or b.closed_at is not null
     or a.closure_status is distinct from 'open' or b.closure_status is distinct from 'open'
     or a.category is null or b.category is distinct from a.category or a.category='cruising'
     or a.organization_id is distinct from b.organization_id then
    raise exception 'Selected pair unavailable for public venue review' using errcode='22023'; end if;
  if exists(select 1 from public.venues where duplicate_of_id=b.id)
     or exists(select 1 from public.venue_slug_redirects where old_slug in(a.slug,b.slug)) then
    raise exception 'Selected drop venue has existing aliases or an active slug conflicts with a redirect' using errcode='22023'; end if;
  if a.country_id is null or b.country_id is distinct from a.country_id
     or nullif(btrim(regexp_replace(lower(coalesce(a.name,'')),'^the\s+','','i')),'') is null
     or btrim(regexp_replace(lower(coalesce(a.name,'')),'^the\s+','','i'))
       is distinct from btrim(regexp_replace(lower(coalesce(b.name,'')),'^the\s+','','i'))
     or length(regexp_replace(coalesce(a.phone,''),'[^0-9]','','g'))<7
     or regexp_replace(coalesce(a.phone,''),'[^0-9]','','g') is distinct from regexp_replace(coalesce(b.phone,''),'[^0-9]','','g')
     or api_private.manual_venue_address_key(a.address) is null
     or api_private.manual_venue_address_key(a.address) is distinct from api_private.manual_venue_address_key(b.address)
     or not coalesce(a.latitude between -90 and 90 and b.latitude between -90 and 90
       and a.longitude between -180 and 180 and b.longitude between -180 and 180
       and (a.latitude<>0 or a.longitude<>0) and (b.latitude<>0 or b.longitude<>0)
       and public.haversine_m(a.latitude,a.longitude,b.latitude,b.longitude)<=25,false) then
    raise exception 'Exact public business identity is not established' using errcode='22023'; end if;
  if exists(select 1 from public.dedup_review_queue q where q.entity_type='venue'
    and least(q.keep_id,q.drop_id)=least(a.id,b.id) and greatest(q.keep_id,q.drop_id)=greatest(a.id,b.id)
    and q.status in('rejected','approved')) then
    raise exception 'This pair already has a reviewed decision' using errcode='PT409'; end if;
  -- Never expose payloads; bind the proposed decision to material receipt identity.
  select coalesce(jsonb_agg(jsonb_build_array(s.id,s.venue_id,s.source_slug,s.source_entity_id,s.source_url,
    s.payload_hash,md5(coalesce(s.payload::text,''))) order by s.id),'[]') into sources
  from public.venue_sources s where s.venue_id in(a.id,b.id);
  revision:=md5(jsonb_build_array(to_jsonb(a),to_jsonb(b),sources)::text);
  select q.id into existing_id from public.dedup_review_queue q where q.entity_type='venue' and q.status='open'
    and least(q.keep_id,q.drop_id)=least(a.id,b.id) and greatest(q.keep_id,q.drop_id)=greatest(a.id,b.id);
  return jsonb_build_object('revision',revision,'existing_review_id',existing_id,
    'keep',jsonb_build_object('id',a.id,'name',a.name,'city',a.city,'postal_code',a.postal_code,'address',a.address,'phone',a.phone),
    'drop',jsonb_build_object('id',b.id,'name',b.name,'city',b.city,'postal_code',b.postal_code,'address',b.address,'phone',b.phone));
end $fn$;
revoke all on function api_private.manual_venue_pair_snapshot(uuid,uuid) from public,anon,authenticated;

create or replace function public.admin_venue_pair_proposal_preview(p_keep_id uuid,p_drop_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
  perform api_private.assert_manual_venue_pair_admin();
  return api_private.manual_venue_pair_snapshot(p_keep_id,p_drop_id);
end $fn$;
revoke all on function public.admin_venue_pair_proposal_preview(uuid,uuid) from public,anon;
grant execute on function public.admin_venue_pair_proposal_preview(uuid,uuid) to authenticated;

create or replace function public.admin_submit_venue_pair_proposal(
  p_keep_id uuid,p_drop_id uuid,p_revision text,p_source_url text,p_evidence_note text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v jsonb; existing uuid; new_id uuid;
begin
  perform api_private.assert_manual_venue_pair_admin();
  if p_confirm is distinct from true or length(btrim(coalesce(p_evidence_note,''))) not between 20 and 800
     or length(coalesce(p_source_url,''))>1000 or coalesce(p_source_url,'') !~ '^https://[^/?#@[:space:]]+(/[^[:space:]]*)?$' then
    raise exception 'Confirm shared business identity and provide a public HTTPS source and evidence note' using errcode='22023'; end if;
  perform 1 from public.venues where id in(p_keep_id,p_drop_id) order by id for update;
  perform 1 from public.venue_sources where venue_id in(p_keep_id,p_drop_id) order by id for share;
  v:=api_private.manual_venue_pair_snapshot(p_keep_id,p_drop_id);
  if p_revision is distinct from v->>'revision' then
    raise exception 'Selected venue records or source receipts changed; refresh preflight' using errcode='PT409'; end if;
  existing:=nullif(v->>'existing_review_id','')::uuid;
  if existing is not null then return jsonb_build_object('review_id',existing,'existing',true); end if;
  insert into public.dedup_review_queue(entity_type,keep_id,drop_id,confidence,reason,source,status,cluster)
  values('venue',p_keep_id,p_drop_id,0,'staff_manual_venue_pair','staff_manual_venue_pair','open',
    jsonb_build_object('manual_venue_pair',true,'auto_eligible',false,'manual_pair_revision',p_revision,
      'manual_proposal',jsonb_build_object('public_source_url',btrim(p_source_url),'evidence_note',btrim(p_evidence_note),
        'submitted_by',auth.uid(),'submitted_at',now())))
  on conflict do nothing returning id into new_id;
  if new_id is null then
    select q.id into existing from public.dedup_review_queue q where q.entity_type='venue' and q.status='open'
      and least(q.keep_id,q.drop_id)=least(p_keep_id,p_drop_id) and greatest(q.keep_id,q.drop_id)=greatest(p_keep_id,p_drop_id);
    if existing is null then raise exception 'Review pair changed; refresh preflight' using errcode='PT409'; end if;
    return jsonb_build_object('review_id',existing,'existing',true);
  end if;
  return jsonb_build_object('review_id',new_id,'existing',false);
end $fn$;
revoke all on function public.admin_submit_venue_pair_proposal(uuid,uuid,text,text,text,boolean) from public,anon;
grant execute on function public.admin_submit_venue_pair_proposal(uuid,uuid,text,text,text,boolean) to authenticated;

-- Keep the normal preview and merge core. The ordinary batch path passes no
-- explicit keeper or the current field-preview decision; even at an unusual
-- confidence threshold it cannot approve
-- a manually submitted pair. The proposal's saved fingerprint is fixed until
-- the normal human decision; both venue rows and receipts are locked on merge.
create or replace function api_private.assert_manual_venue_pair_review(p_id uuid,p_keep_id uuid,p_lock boolean)
returns void language plpgsql security definer set search_path='' as $fn$
declare q public.dedup_review_queue%rowtype; v jsonb;
begin
  select * into q from public.dedup_review_queue where id=p_id and status='open';
  if q.id is null or q.source is distinct from 'staff_manual_venue_pair' then return; end if;
  perform api_private.assert_manual_venue_pair_admin();
  if p_keep_id is distinct from q.keep_id then
    raise exception 'Manual venue pair requires the exact proposed keeper and individual review' using errcode='22023'; end if;
  if p_lock then
    if current_setting('app.manual_venue_pair_review',true) is distinct from
       (q.id::text||':'||(q.cluster->>'manual_pair_revision')) then
      raise exception 'Manual venue pair requires the current individual merge preview' using errcode='22023';
    end if;
    perform 1 from public.venues where id in(q.keep_id,q.drop_id) order by id for update;
    perform 1 from public.venue_sources where venue_id in(q.keep_id,q.drop_id) order by id for share;
  end if;
  v:=api_private.manual_venue_pair_snapshot(q.keep_id,q.drop_id);
  if v->>'revision' is distinct from q.cluster->>'manual_pair_revision' then
    raise exception 'Manual venue pair changed; do not merge stale evidence' using errcode='PT409'; end if;
end $fn$;
revoke all on function api_private.assert_manual_venue_pair_review(uuid,uuid,boolean) from public,anon,authenticated;

-- Insert narrowly scoped preflight calls into the existing reviewed merge and
-- preview entry points. Fail migration if their expected anchor changes.
do $patch$
declare d text; a text; replacement text;
begin
  d:=pg_get_functiondef('api_private.approve_dedup_review(uuid,uuid)'::regprocedure);
  a:='  v_keep := q.keep_id; v_drop := q.drop_id;';
  replacement:='  perform api_private.assert_manual_venue_pair_review(p_id,p_keep_id,true);'||chr(10)||a;
  if strpos(d,replacement)=0 then
    if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Dedup approval anchor changed'; end if;
    execute replace(d,a,replacement);
  end if;
  d:=pg_get_functiondef('public.preview_dedup_review_merge(uuid,uuid)'::regprocedure);
  a:='  kb := CASE WHEN ka=q.keep_id THEN q.drop_id ELSE q.keep_id END;';
  replacement:=a||chr(10)||'  PERFORM api_private.assert_manual_venue_pair_review(p_id,ka,false);';
  if strpos(d,replacement)=0 then
    if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Dedup preview anchor changed'; end if;
    execute replace(d,a,replacement);
  end if;
  -- Ordinary field selection still requires a nonempty object. The new manual
  -- proposal uses this same revision-bound path even with no field overrides.
  d:=pg_get_functiondef('api_private.approve_dedup_review_fields(uuid,uuid,jsonb,text)'::regprocedure);
  a:=$old$  IF jsonb_typeof(p_choices) IS DISTINCT FROM 'object' OR p_choices='{}'::jsonb THEN$old$;
  replacement:=$new$  IF jsonb_typeof(p_choices) IS DISTINCT FROM 'object' THEN$new$;
  if strpos(d,a)>0 then
    if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Dedup fields object anchor changed'; end if;
    d:=replace(d,a,replacement);
  elsif strpos(d,replacement)=0 then raise exception 'Dedup fields object anchor changed';
  end if;
  a:=$old$  IF NOT FOUND THEN RAISE EXCEPTION 'review pair is no longer open'; END IF;$old$;
  replacement:=a||chr(10)||$new$  IF p_choices='{}'::jsonb AND q.source IS DISTINCT FROM 'staff_manual_venue_pair' THEN
    RAISE EXCEPTION 'expected field choices'; END IF;$new$;
  if strpos(d,replacement)=0 then
    if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Dedup fields row anchor changed'; end if;
    d:=replace(d,a,replacement);
  end if;
  a:=$old$  actual_keep := (preview->>'keep_id')::uuid;$old$;
  replacement:=a||chr(10)||$new$  IF q.source='staff_manual_venue_pair' THEN
    IF EXISTS(SELECT 1 FROM jsonb_each_text(p_choices) c WHERE c.key IN ('name','category','address','postal_code','timezone','phone','coordinates') AND c.value IS DISTINCT FROM actual_keep::text) THEN
      RAISE EXCEPTION 'Keep the verified canonical identity and location for this manual pair'; END IF;
    PERFORM set_config('app.manual_venue_pair_review',q.id::text||':'||(q.cluster->>'manual_pair_revision'),true);
    IF p_choices='{}'::jsonb THEN
      PERFORM set_config('app.merge_gap_skip','name,category,address,postal_code,timezone,phone,latitude,longitude',true);
      result:=api_private.approve_dedup_review(p_id,actual_keep);
      PERFORM set_config('app.manual_venue_pair_review','',true);
      PERFORM set_config('app.merge_gap_skip','',true);
      RETURN result;
    END IF;
  END IF;$new$;
  if strpos(d,replacement)=0 then
    if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Dedup fields preview anchor changed'; end if;
    d:=replace(d,a,replacement);
  end if;
  -- Keyword case varies across deployed definitions; use the exact current body.
  a:=$old$  result:=api_private.approve_dedup_review(p_id,actual_keep);$old$||chr(10)||$old$  perform set_config('app.merge_gap_skip','',true);$old$;
  if strpos(d,a)=0 then a:=$old$  result:=api_private.approve_dedup_review(p_id,actual_keep);$old$||chr(10)||$old$  PERFORM set_config('app.merge_gap_skip','',true);$old$; end if;
  replacement:=$new$  IF q.source='staff_manual_venue_pair' THEN
    PERFORM set_config('app.merge_gap_skip',concat_ws(',',nullif(current_setting('app.merge_gap_skip',true),''),'name,category,address,postal_code,timezone,phone,latitude,longitude'),true);
  END IF;$new$||chr(10)||a||chr(10)||$new$  IF q.source='staff_manual_venue_pair' THEN PERFORM set_config('app.manual_venue_pair_review','',true); END IF;$new$;
  if strpos(d,replacement)=0 then
    if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Dedup fields merge anchor changed'; end if;
    d:=replace(d,a,replacement);
  end if;
  execute d;
end $patch$;
