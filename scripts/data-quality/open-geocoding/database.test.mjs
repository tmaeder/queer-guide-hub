import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {selectionSQL,applySQL,settleSQL} from './database.mjs'

test('Real PostgreSQL: stale evidence, safety gates, fill-only writes and atomic rollback',()=>{
  const pg=process.env.PG_BIN || (existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb')?'/opt/homebrew/opt/postgresql@17/bin':execFileSync('pg_config',['--bindir'],{encoding:'utf8'}).trim())
  const root=mkdtempSync(join(tmpdir(),'qg-open-geocoding-'))
  const socket=process.env.PG_TEST_SOCKET || root
  const run=(name,args,input)=>execFileSync(join(pg,name),args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe']})
  const sql=query=>run('psql',['-XqAt','-h',socket,'-p','55455','-d','postgres','-v','ON_ERROR_STOP=1'],query).trim()
  run('initdb',['-D',join(root,'data'),'-A','trust','-N'])
  run('pg_ctl',['-D',join(root,'data'),'-l',join(root,'postgres.log'),'-o',`-h "" -k ${socket} -p 55455`,'-w','start'])
  try {
    const rpc=readFileSync(new URL('../../../supabase/migrations/99991798405727_address_point_replaces_city_centroid.sql',import.meta.url),'utf8')
      .replace(/^(?:revoke|grant) .*$/gm,'').replace(/do \$verify\$[\s\S]*$/,'')
    sql(`create table countries(id uuid primary key,code text,duplicate_of_id uuid);
      create table cities(id uuid primary key,country_id uuid,duplicate_of_id uuid,name text,name_en text,latitude numeric,longitude numeric,timezone text);
      create table venues(id uuid primary key,name text,address text,street text,house_number text,city text,city_id uuid,country_id uuid,
        postal_code text,latitude numeric(10,8),longitude numeric(11,8),timezone text,safety_gated boolean default false,
        gated_location_private boolean default false,duplicate_of_id uuid,review_status text,updated_at timestamptz default now());
      create table entity_location_jobs(entity_table text,entity_id uuid,fingerprint text,status text,last_error text,attempts int,next_attempt_at timestamptz,updated_at timestamptz);
      create table entity_location_audit(entity_table text,entity_id uuid,source text,before_data jsonb,patch jsonb);
      create table organizations(like venues including all);alter table organizations drop column city;
      create function location_is_high_risk(uuid,uuid) returns boolean language sql as $$select false$$;
      create function entity_location_fingerprint(p jsonb) returns text language sql immutable as $$
        select md5(jsonb_build_array(p->'address',p->'city',p->'city_id',p->'country',p->'country_id',p->'postal_code',p->'latitude',p->'longitude',p->'timezone')::text)$$;
      insert into countries values(md5('country')::uuid,'US',null);
      insert into cities values(md5('city')::uuid,md5('country')::uuid,null,'Example','Example',40,-75,'America/New_York');
      insert into venues(id,name,address,city,city_id,country_id,postal_code) values(md5('venue')::uuid,'Keep name','123 Main St','Example',md5('city')::uuid,md5('country')::uuid,'12345');
      insert into entity_location_jobs select 'venues',id,entity_location_fingerprint(to_jsonb(t)),'pending',null,0,now(),now() from venues t;${rpc}`)
    const select=selectionSQL('venues','2026-12-16.0').replace(/;$/,'')
    assert.equal(sql(selectionSQL('organizations','2026-12-16.0')),'')
    const row=JSON.parse(sql(`select row_to_json(q) from (${select}) q;`))
    const result={outcome:'matched',patch:{latitude:40.001234567,longitude:-75.001234567,timezone:'America/New_York'},point:{id:'verified',sources:[{license:'CC-BY-4.0',dataset:'example'}]}}
    sql('update venues set safety_gated=true;')
    assert.equal(sql(applySQL(row,result,'2026-12-16.0')),'blocked_by_policy')
    assert.equal(sql('select count(*) from entity_location_audit;'),'0')
    sql("update venues set safety_gated=false,street='Changed';")
    assert.equal(sql(applySQL(row,result,'2026-12-16.0')),'blocked_by_policy')
    sql("update venues set street=null,address='456 Changed St';")
    assert.equal(sql(applySQL(row,result,'2026-12-16.0')),'stale')
    sql("update venues set address='123 Main St';")
    sql(`create function clamp_point() returns trigger language plpgsql as $$begin new.latitude=41;return new;end$$;
      create trigger simulate_location_guard before update of latitude on venues for each row execute function clamp_point();`)
    assert.throws(()=>sql(applySQL(row,result,'2026-12-16.0')))
    assert.equal(sql('select count(*) from venues where latitude is not null;'),'0')
    assert.equal(sql('select count(*) from entity_location_audit;'),'0')
    sql('drop trigger simulate_location_guard on venues;')
    assert.equal(sql(applySQL(row,result,'2026-12-16.0')),'applied')
    assert.equal(sql("select count(*) from venues where name='Keep name' and address='123 Main St' and postal_code='12345' and latitude=40.00123457;"),'1')
    assert.equal(sql("select count(*) from entity_location_jobs where status='done' and last_error like 'overture-addresses:2026-12-16.0:%:matched';"),'1')
    assert.equal(sql('select count(*) from entity_location_audit;'),'1')
    assert.equal(sql(applySQL(row,result,'2026-12-16.0')),'stale')
    sql('update venues set latitude=null,longitude=null,timezone=null;update entity_location_jobs set last_error=null;')
    const fresh=JSON.parse(sql(`select row_to_json(q) from (${select}) q;`))
    sql(settleSQL('venues',[{row:fresh,result:{outcome:'ambiguous_address',patch:{}}}],'2026-12-16.0'))
    assert.equal(sql("select status from entity_location_jobs;"),'no_match')
    assert.equal(sql(selectionSQL('venues','2026-12-16.0')),'')
    sql("update venues set house_number='123';")
    assert.notEqual(sql(selectionSQL('venues','2026-12-16.0')),'')
    // Events: the city's midpoint is replaced and re-stamped; a corrected position is not.
    const stamp=JSON.stringify({latitude:{value:40,source:'derived:city_centroid'},longitude:{value:-75,source:'derived:city_centroid'}})
    sql(`create table events(like venues including all);alter table events rename column name to title;
      alter table events add start_date timestamptz default now()+interval '9 days',add end_date timestamptz,add field_provenance jsonb,add is_public boolean default true;
      insert into events(id,title,address,city,city_id,country_id,latitude,longitude,timezone,field_provenance)
        select md5(n)::uuid,n,'123 Main St','Example',md5('city')::uuid,md5('country')::uuid,lat,-75,'America/New_York','${stamp}'
        from (values('midpoint',40),('corrected',40.5)) v(n,lat);
      insert into entity_location_jobs select 'events',id,entity_location_fingerprint(to_jsonb(t)),'pending',null,0,now(),now() from events t;`)
    const events=()=>JSON.parse(sql(`select coalesce(json_agg(q),'[]') from (${selectionSQL('events','2026-12-16.0').replace(/;$/,'')}) q;`))
    const midpoint=events().find(e=>e.name==='midpoint'),corrected=events().find(e=>e.name==='corrected')
    assert.equal(midpoint.city_centroid,true)
    assert.equal(corrected.city_centroid,false)
    // Held by an earlier run of the same release: selected again, the corrected one not.
    sql(settleSQL('events',[midpoint,corrected].map(row=>({row,result:{outcome:'existing_coordinate_conflict',patch:{}}})),'2026-12-16.0'))
    assert.deepEqual(events().map(e=>e.name),['midpoint'])
    // Held for their license by the old rule: looked at once more, then settled.
    sql(settleSQL('events',events().map(row=>({row,result:{outcome:'license_review_required',patch:{}}})),'2026-12-16.0'))
    assert.deepEqual(events().map(e=>e.name),['midpoint'])
    sql(settleSQL('events',events().map(row=>({row,result:{outcome:'license_not_accepted',patch:{}}})),'2026-12-16.0'))
    assert.deepEqual(events().map(e=>e.name),[])
    sql("update entity_location_jobs set last_error=null where entity_table='events' and entity_id=md5('midpoint')::uuid;")
    const point={...result,patch:{latitude:40.001234567,longitude:-75.001234567,postal_code:'12345'}}
    assert.equal(sql(applySQL(events()[0],point,'2026-12-16.0')),'applied')
    assert.equal(sql("select latitude||' '||postal_code||' '||(field_provenance#>>'{latitude,source}') from events where title='midpoint';"),'40.00123457 12345 overture-addresses')
    assert.deepEqual(events().map(e=>e.name),[])
  }finally {
    run('pg_ctl',['-D',join(root,'data'),'-m','fast','-w','stop'])
    rmSync(root,{recursive:true,force:true})
  }
})
