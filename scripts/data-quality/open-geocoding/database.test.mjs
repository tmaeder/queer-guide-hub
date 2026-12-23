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
    const migration=readFileSync(new URL('../../../supabase/migrations/99991797870529_geocode_events_and_prioritize_location_work.sql',import.meta.url),'utf8')
    const rpc=migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.apply_entity_location'),migration.indexOf('CREATE OR REPLACE FUNCTION public.refresh_stale'))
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
  }finally {
    run('pg_ctl',['-D',join(root,'data'),'-m','fast','-w','stop'])
    rmSync(root,{recursive:true,force:true})
  }
})
