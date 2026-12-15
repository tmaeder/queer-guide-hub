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
subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1'],input=sql,text=True,check=True)
print('PASS: 446 cruise photos; existing images, source facts, credits, badges, RLS and reruns')
