from pathlib import Path
import json, re, subprocess
from urllib.parse import urlparse
root=Path(__file__).resolve().parents[3]
manifest=json.loads((root/'docs/research/cruise-photos-20261215.json').read_text())['items']
assert len(manifest)==417 and len({p['event_id'] for p in manifest})==417
for item in manifest:
 assert not re.search(r'icon|logo|badge|\.svg($|\?)',item['image_url'],re.I),item['title']
 assert urlparse(item['image_url']).scheme=='https'
 assert item['image_metadata'].get('credit')
 assert urlparse(item['image_metadata']['source_url']).scheme in ('http','https')
 assert not re.search(r'\s',item['image_metadata']['source_url'])
quote=lambda s:"'"+s.replace("'","''")+"'"
sql='begin;\n'+(root/'tests/sql/cruise_photos/fixture.sql').read_text()
sql+="create temporary table expected_photos(id uuid,image_url text);\n"
for item in manifest:
 sql+="insert into expected_photos values("+quote(item['event_id'])+","+quote(item['image_url'])+");\n"
 sql+="insert into events(id,slug,title) values("+','.join(map(quote,[item['event_id'],item['event_id'],item['title']]))+");\n"
 if item.get('replace_tour_placeholder'):
  placeholder='https://example.test/Disclaimer-Icon-2.png' if 'Everything To Sea' in item['title'] else 'https://example.test/badge.svg'
  sql+="insert into tour_departures values("+quote(item['event_id'])+","+quote(item['event_id'])+","+quote(placeholder)+",'{}');\n"
# Existing photos, including one row covered by the import, must win on rerun.
for n in range(29):
 uid=f'00000000-0000-4000-8000-{n:012d}'
 sql+=f"insert into events(id,slug,title,images) values('{uid}','existing-{n}','Existing cruise',array['https://example.test/existing.jpg']);\n"
sql+="update events set images=array['https://example.test/editor.jpg'] where id="+quote(manifest[0]['event_id'])+";\n"
sql+="update events set event_type='party' where id='5e8167c2-20db-442e-8249-ecab1fc7d531';\n"
sql+="insert into cruise_sailings(event_id) select id from events;create temporary table before_photos as select id,to_jsonb(e) record from events e;\n"
for name in ['99991797091265_cruise_list_past_and_search.sql','99991797225454_list_cruises_risk_per_country.sql']:
 sql+=(root/'supabase/migrations'/name).read_text()+'\n'
sql+='commit;\n'
photo='\n'.join(p.read_text() for p in sorted((root/'supabase/migrations').glob('*_cruise_photos.sql')))
sql+=photo+'\n'+photo+'\n'+(root/'tests/sql/cruise_photos/assertions.sql').read_text()
sql+=(root/'supabase/migrations/99991797371124_cruise_list_groups_departures.sql').read_text().split('-- ===== get_cruise_sailing')[0]+'\ncommit;\n'
sql+="""
create sequence cruise_risk_calls;
grant usage,select,update on sequence cruise_risk_calls to anon;
create or replace function cruise_country_risk(uuid) returns jsonb language plpgsql stable as $$begin
 perform nextval('cruise_risk_calls');return '{"high_risk":true}'::jsonb;end$$;
insert into cities(id,name,country_id) values(md5('fixture-port')::uuid,'Port',md5('fixture-country')::uuid);
insert into cruise_ports(event_id,seq,city_id,is_sea_day,status)
 select e.id,n,md5('fixture-port')::uuid,false,'active'
 from (select id from events where is_public order by id limit 3) e cross join generate_series(1,3) n;
update events set start_date=current_date-14,end_date=current_date-7
 where id=(select id from events where is_public and slug not like 'existing-%' order by id limit 1);
create temporary table grouped_before(label text primary key,value jsonb);
grant select,insert on grouped_before to anon;
set role anon;
insert into grouped_before values
 ('upcoming',list_cruises(p_limit=>12)),
 ('search',list_cruises(p_q=>'Existing',p_limit=>12)),
 ('offset',list_cruises(p_offset=>12,p_limit=>12)),
 ('past',list_cruises(p_from=>null,p_past=>true,p_limit=>12));
reset role;
begin;
"""
performance='\n'.join(p.read_text() for p in sorted((root/'supabase/migrations').glob('*_cruise_grouped_list_performance.sql')))
assert performance,'Grouped cruise performance migration missing'
sql+=performance+'\n'+performance+"\ncommit;\n"
sql+="""
begin;
set local role anon;
set local statement_timeout='3s';
do $$declare original record;actual jsonb;begin
 for original in select * from grouped_before loop
  actual:=case original.label
   when 'upcoming' then list_cruises(p_limit=>12)
   when 'search' then list_cruises(p_q=>'Existing',p_limit=>12)
   when 'offset' then list_cruises(p_offset=>12,p_limit=>12)
   when 'past' then list_cruises(p_from=>null,p_past=>true,p_limit=>12) end;
  if actual is distinct from original.value then raise exception 'Grouped cruise output changed: %',original.label;end if;
 end loop;
 actual:=list_cruises(p_q=>'Existing',p_limit=>12);
 if (actual->>'total')::int<>1 or jsonb_array_length(actual#>'{items,0,more_dates}')<>27
 then raise exception 'Grouped departures or private-sailing exclusion changed';end if;
end$$;
select setval('cruise_risk_calls',1,false);
do $$declare actual jsonb;begin
 actual:=list_cruises(p_limit=>12);
 if not (select is_called and last_value=1 from cruise_risk_calls)
 then raise exception 'Country risk must be evaluated once per country, not per port';end if;
 if not exists(select 1 from jsonb_array_elements(actual->'items') i where (i->>'high_risk_ports')::int=3)
 then raise exception 'Per-port legal risk counts changed';end if;
end$$;
commit;
"""
subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1'],input=sql,text=True,check=True)
print('PASS: 446 cruise photos; grouped pagination/search/past dates; legal risk memoization, RLS and reruns')
