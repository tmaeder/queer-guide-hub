const tables=['events','venues','organizations','hotels']
export const literal=value=>value==null?'null':`'${String(value).replaceAll("'","''")}'`
const json=value=>`${literal(JSON.stringify(value))}::jsonb`
const tableName=table=>{if(!tables.includes(table))throw new Error('Unsupported table');return table}
const evidenceFingerprint=`md5(jsonb_build_array(to_jsonb(t)->'street',to_jsonb(t)->'house_number',
  c.latitude,c.longitude,c.name,c.name_en,c.timezone,k.code)::text)`

// Events only: run_event_geo_fill stamps the city's midpoint; a later correction changes the value.
const cityCentroid=(table,payload)=>table==='events'?`public.event_has_city_centroid(${payload})`:'false'

export function eligible(table,alias='t',payload=`to_jsonb(${alias})`) {
  tableName(table)
  const r=payload
  return `${alias}.safety_gated is not true and coalesce(${r}->>'gated_location_private','false')<>'true'
    and ${alias}.duplicate_of_id is null
    and coalesce(${r}->>'review_status','')<>'archived'
    and coalesce(${r}->>'status','') not in ('archived','cancelled','deleted','rejected')
    and coalesce(${r}->>'is_public','true')='true'
    and ${alias}.city_id is not null and ${alias}.country_id is not null
    and not public.location_is_high_risk(${alias}.country_id,${alias}.city_id)
    ${table==='events'?`and coalesce(nullif(${r}->>'end_date',''),nullif(${r}->>'start_date',''))::timestamptz>=now()`:''}`
}

export function selectionSQL(table,release,after='00000000-0000-0000-0000-000000000000',limit=5000,venueReview='all') {
  tableName(table)
  if (!/^[a-f0-9-]{36}$/.test(after) || !Number.isInteger(limit) || limit<1 || limit>5000) throw new Error('Invalid selection bounds')
  if(!['all','approved','remaining'].includes(venueReview))throw new Error('Invalid venue review selection')
  return `select '${table}' entity_table,t.id,public.entity_location_fingerprint(t.payload) fingerprint,
    ${evidenceFingerprint.replaceAll('to_jsonb(t)','t.payload')} evidence_fingerprint,
    j.fingerprint job_fingerprint,t.address,t.payload->>'street' street,t.payload->>'house_number' house_number,
    coalesce(t.payload->>'name',t.payload->>'title') name,t.postal_code,t.latitude,t.longitude,t.timezone,
    ${cityCentroid(table,'t.payload')} city_centroid,c.latitude city_latitude,c.longitude city_longitude,c.timezone city_timezone,
    array_remove(array[c.name,c.name_en,t.city],null) city_aliases,k.code country_code
    from (select * from public.entity_location_jobs where entity_table='${table}'
      and entity_id>${literal(after)}::uuid and status<>'running') j
    cross join lateral(select source.id,source.city_id,source.country_id,source.duplicate_of_id,source.safety_gated,
      source.address,${table==='organizations'?'null::text':'source.city'} city,
      source.postal_code,source.latitude,source.longitude,source.timezone,to_jsonb(source) payload
      from public.${table} source where source.id=j.entity_id and source.safety_gated is not true
        and source.duplicate_of_id is null offset 0) t
    join public.cities c on c.id=t.city_id and c.country_id=t.country_id and c.duplicate_of_id is null
    join public.countries k on k.id=t.country_id and k.duplicate_of_id is null
    where ${eligible(table,'t','t.payload')} and j.status<>'running'
      ${venueReview==='all'?'':`and (t.payload->>'review_status') ${venueReview==='approved'?"='approved'":"is distinct from 'approved'"}`}
      and (t.latitude is null or t.longitude is null or nullif(btrim(t.postal_code),'') is null or nullif(btrim(t.timezone),'') is null
        or ${cityCentroid(table,'t.payload')})
      and (coalesce(j.last_error,'') not like (${literal(`overture-addresses:${release}:`)}
        ||public.entity_location_fingerprint(t.payload)||':'||${evidenceFingerprint.replaceAll('to_jsonb(t)','t.payload')}||':%')
        -- held only because the midpoint counted as an existing position
        or (${cityCentroid(table,'t.payload')} and j.last_error like '%:existing_coordinate_conflict')
        -- held before two more sources were accepted; new runs write license_not_accepted
        or j.last_error like '%:license_review_required')
      order by j.entity_id limit ${limit};`
}

export function applySQL(row,result,release) {
  const table=tableName(row.entity_table)
  if (!/^[a-f0-9-]{36}$/.test(row.id)||!/^[a-f0-9]{32}$/.test(row.fingerprint)) throw new Error('Invalid identity')
  const patch=result.patch || {}
  if (Object.keys(patch).some(key=>!['latitude','longitude','postal_code','timezone'].includes(key))) throw new Error('Unsupported patch')
  const provenance={provider:result.point?'overture-addresses':'existing_location',release,id:result.point?.id,
    sources:result.point?.sources,field_sources:result.field_sources,attribution:'https://docs.overturemaps.org/attribution/'}
  const reason=`overture-addresses:${release}:`
  let delimiter='$qg_open_geocoding$'
  while(JSON.stringify([row,result,release]).includes(delimiter)) delimiter=delimiter.replace('$qg_','$qg_x_')
  return `begin;set local lock_timeout='2s';set local statement_timeout='30s';set local app.entity_tag_sync='on';
    create temporary table geocoding_receipt(outcome text) on commit drop;
    do ${delimiter} declare r jsonb; response jsonb; final_row jsonb; k text;v jsonb;
    begin
      select to_jsonb(t) into r from public.${table} t where id=${literal(row.id)}::uuid for update;
      if r is null or public.entity_location_fingerprint(r)<>${literal(row.fingerprint)} then
        insert into geocoding_receipt values('stale');return;end if;
      if not exists(select 1 from public.${table} t
        join public.cities c on c.id=t.city_id and c.country_id=t.country_id and c.duplicate_of_id is null
        join public.countries k on k.id=t.country_id and k.duplicate_of_id is null
        where t.id=${literal(row.id)}::uuid and ${eligible(table)}
          and ${evidenceFingerprint}=${literal(row.evidence_fingerprint)}) then
        insert into geocoding_receipt values('blocked_by_policy');return;end if;
      perform 1 from public.entity_location_jobs where entity_table='${table}' and entity_id=${literal(row.id)}::uuid
        and fingerprint in (${literal(row.fingerprint)},${literal(row.job_fingerprint)}) and status<>'running' for update;
      if not found then insert into geocoding_receipt values('stale_job');return;end if;
      response:=public.apply_entity_location('${table}',${literal(row.id)}::uuid,${literal(row.fingerprint)},${json(patch)},${literal(JSON.stringify(provenance))});
      if coalesce((response->>'blocked')::boolean,false) or coalesce((response->>'stale')::boolean,false) then
        raise exception using errcode='23514',message='Location application blocked';end if;
      select to_jsonb(t) into final_row from public.${table} t where id=${literal(row.id)}::uuid;
      if not exists(select 1 from public.${table} t where id=${literal(row.id)}::uuid and ${eligible(table)}) then
        raise exception using errcode='23514',message='Location became gated';end if;
      for k,v in select key,value from jsonb_each(${json(patch)}) loop
        if k in ('latitude','longitude') then
          if final_row->>k is null or abs((final_row->>k)::double precision-(v#>>'{}')::double precision)>0.00000001 then
            raise exception using errcode='23514',message='Location policy changed approved point';end if;
        elsif final_row->k is distinct from v then
          raise exception using errcode='23514',message='Location policy changed approved field';end if;
      end loop;
      update public.entity_location_jobs set fingerprint=public.entity_location_fingerprint(final_row),
        status=case when nullif(btrim(final_row->>'postal_code'),'') is not null and final_row->>'latitude' is not null
          and final_row->>'longitude' is not null and nullif(btrim(final_row->>'timezone'),'') is not null then 'done' else 'no_match' end,
        last_error=${literal(reason)}||public.entity_location_fingerprint(final_row)||':'||${literal(row.evidence_fingerprint)}||':'||${literal(result.outcome)},
        attempts=0,next_attempt_at=now()+interval '7 days',updated_at=now()
        where entity_table='${table}' and entity_id=${literal(row.id)}::uuid
          and fingerprint in (${literal(row.fingerprint)},${literal(row.job_fingerprint)}) and status<>'running';
      insert into geocoding_receipt values(${literal(Object.keys(patch).length?'applied':result.outcome)});
    end ${delimiter};
    select outcome from geocoding_receipt;commit;`
}

export function settleSQL(table,plans,release) {
  tableName(table)
  if(!plans.length||plans.length>250||plans.some(({row,result})=>row.entity_table!==table||Object.keys(result.patch||{}).length))throw new Error('Invalid unchanged batch')
  const rows=plans.map(({row,result})=>({id:row.id,fingerprint:row.fingerprint,job_fingerprint:row.job_fingerprint,
    evidence_fingerprint:row.evidence_fingerprint,outcome:result.outcome}))
  return `with reviewed as materialized(select * from jsonb_to_recordset(${json(rows)})
      p(id uuid,fingerprint text,job_fingerprint text,evidence_fingerprint text,outcome text)),
    checked as materialized(select p.*,t.postal_code,t.latitude,t.longitude,t.timezone from reviewed p
      join public.${table} t on t.id=p.id
      join public.cities c on c.id=t.city_id and c.country_id=t.country_id and c.duplicate_of_id is null
      join public.countries k on k.id=t.country_id and k.duplicate_of_id is null
      where ${eligible(table)} and public.entity_location_fingerprint(to_jsonb(t))=p.fingerprint
        and ${evidenceFingerprint}=p.evidence_fingerprint)
    update public.entity_location_jobs j set status=case when nullif(btrim(p.postal_code),'') is not null
      and p.latitude is not null and p.longitude is not null and nullif(btrim(p.timezone),'') is not null then 'done' else 'no_match' end,
      fingerprint=p.fingerprint,last_error=${literal(`overture-addresses:${release}:`)}||p.fingerprint||':'||p.evidence_fingerprint||':'||p.outcome,
      attempts=0,next_attempt_at=now()+interval '7 days',updated_at=now()
      from checked p where j.entity_table='${table}' and j.entity_id=p.id
        and j.fingerprint in (p.fingerprint,p.job_fingerprint) and j.status<>'running'
      returning j.entity_id id,p.outcome;`
}

export function managementClient(token,project='xqeacpakadqfxjxjcewc') {
  if (!token || !/^[a-z]{20}$/.test(project)) throw new Error('Database credentials missing')
  return async query=>{
    // Never retry writes: a lost HTTP response can follow a committed transaction.
    const response=await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`,{
      method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',
        'User-Agent':'queer.guide/location-quality (https://queer.guide)'},
      body:JSON.stringify({query}),signal:AbortSignal.timeout(90000)
    })
    if(!response.ok) throw new Error(`Database request failed (${response.status}); reconcile before retrying`)
    const result=await response.json()
    if(!Array.isArray(result))throw new Error('Unexpected database response')
    return result
  }
}
