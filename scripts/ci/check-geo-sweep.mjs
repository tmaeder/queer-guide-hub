import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function geoSweepFixture(query) {
  return `with countries(id,code)as(values(1,'AA'),(2,'BB'),(3,'aa'),(4,null::text)),
    venues(id,name,latitude,longitude,country_id,duplicate_of_id)as(values
      (md5('inside')::uuid,'Inside',0.5::numeric,0.5::numeric,1,null::uuid),
      (md5('wrong')::uuid,'Wrong country',0.5,1.1,1,null),
      (md5('coast')::uuid,'Coastal tolerance',1.01,0.5,1,null),
      (md5('border')::uuid,'Border tolerance',0.5,1.005,1,null),
      (md5('offshore')::uuid,'Offshore',10,10,1,null),
      (md5('disputed')::uuid,'Disputed',0.5,3.5,1,null),
      (md5('case')::uuid,'Case equivalent',0.5,0.5,3,null),
      (md5('missingclaim')::uuid,'Missing claim',0.5,1.1,4,null)),
    events(id,title,latitude,longitude,country_id,duplicate_of_id)as(values
      (md5('event')::uuid,'Same coordinate event',0.5::numeric,1.1::numeric,1,null::uuid)),
    organizations(id,name,latitude,longitude,country_id)as(values
      (md5('organization')::uuid,'Same coordinate organization',0.5::numeric,1.1::numeric,1)),
    hotels(id,name,latitude,longitude,country_id)as(values
      (md5('hotel')::uuid,'Same coordinate hotel',0.5::numeric,1.1::numeric,1)),
    geo_boundary_cells(id,iso_a2,geom)as(values
      (1,'AA',ST_MakeEnvelope(0,0,1,1,4326)),
      (2,'BB',ST_MakeEnvelope(1,0,2,1,4326)),
      (3,null::text,ST_MakeEnvelope(3,0,4,1,4326)),
      (4,null::text,ST_MakeEnvelope(0,0,1,1,4326))),
    actual(t,id,nm,claimed,actual,kind,violation,lat,lng)as(${query.trim().replace(/;$/, '')}),
    expected(t,id,actual,kind,violation)as(values
      ('venue',md5('wrong')::uuid,'BB','contains','country_mismatch'),
      ('venue',md5('offshore')::uuid,null,'none','offshore'),
      ('venue',md5('disputed')::uuid,null,'contains','undecidable'),
      ('venue',md5('missingclaim')::uuid,'BB','contains','country_mismatch'),
      ('event',md5('event')::uuid,'BB','contains','country_mismatch'),
      ('organization',md5('organization')::uuid,'BB','contains','country_mismatch'),
      ('hotel',md5('hotel')::uuid,'BB','contains','country_mismatch'))
    select count(*)from((select t,id,actual,kind,violation from actual except select *from expected)
      union all(select *from expected except select t,id,actual,kind,violation from actual))difference;`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const connection=process.env.DB_URL;
  if(!connection||!['localhost','127.0.0.1','[::1]'].includes(new URL(connection).hostname))throw Error('Isolated local DB_URL required');
  const sql=query=>execFileSync('psql',[connection,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8'}).trim();
  const definition=sql("select pg_get_functiondef('public.geo_containment_violations(integer)'::regprocedure)");
  const match=/\bAS\s+(\$\w*\$)([\s\S]*?)\1/i.exec(definition);
  if(!match||!/limit\s+p_limit/i.test(match[2]))throw Error('Unexpected geo validator definition');
  assert.equal(sql(geoSweepFixture(match[2].replace(/limit\s+p_limit/i,'limit null'))),'0');
  console.log('Geo sweep: exact findings preserve shared coordinates, four domains, disputed features and coast/border tolerances.');
}
