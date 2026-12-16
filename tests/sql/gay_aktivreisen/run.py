from pathlib import Path
import json
import os
import subprocess
import uuid

root = Path(__file__).resolve().parents[3]
manifest = json.loads((root / 'docs/research/gay-aktivreisen-20261216.json').read_text())
items = manifest['items']
assert len(items) == len({item['source_key'] for item in items}) == 20
assert sum(item['booking_status'] == 'waitlist' for item in items) == 2
assert all(item['currency'] == 'EUR' and item['image_metadata']['credit'] and
           item['title_i18n']['de'] and item['description_i18n']['de'] for item in items)
if os.environ.get('PGHOST', 'localhost') not in ('localhost', '127.0.0.1', '::1'):
    raise RuntimeError('Import fixtures require local PostgreSQL')
command = ['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q']
database = 'qg_active_tours_' + uuid.uuid4().hex[:12]
quote = lambda value: "'" + value.replace("'", "''") + "'"
subprocess.run(command + ['-d', 'postgres', '-c', 'create database ' + database], check=True)
try:
    def apply(sql):
        subprocess.run(command + ['-d', database], input=sql, text=True, check=True)
    fixture = (root / 'tests/sql/gay_aktivreisen/fixture.sql').read_text()
    for code in sorted({code for item in items for code in item['country_codes']}):
        fixture += f"insert into countries(id,code,name,slug) values(md5({quote(code)})::uuid,{quote(code)},{quote(code)},{quote(code.lower())});\n"
    apply(fixture)
    apply((root / 'supabase/migrations/99991797340782_trips_tours_schema.sql').read_text())
    apply("alter table tour_departures add image_url text,add image_metadata jsonb,add title_i18n jsonb default '{}',add description text,add description_i18n jsonb default '{}';")
    first = items[0]
    apply("insert into events(slug,title,description,images,event_type,start_date,end_date,website,data_source,external_id) values('existing-winter','Human title','Human description',array['https://example.test/editor.jpg'],'tour'," + quote(first['starts_on']) + ',' + quote(first['ends_on']) + ',' + quote(first['source_url']) + ",'other-calendar','existing-calendar');")
    migration, = (root / 'supabase/migrations').glob('*_gay_aktivreisen_tours.sql')
    sql = migration.read_text()
    assert json.loads(sql.split('$gay_aktivreisen$')[1]) == items
    apply(sql)
    checks = '''
    do $$declare payload jsonb;begin
      if (select count(*) from tour_departures)<>20 or (select count(*) from events)<>20 or
         (select count(*) from organizations)<>1 then raise exception 'Duplicate or missing imports';end if;
      if exists(select 1 from tour_departures t join events e on e.id=t.event_id
        where t.organization_id is null or t.image_url is null or t.currency<>'EUR'
        or t.price_from<=0 or t.starts_on<>e.start_date::date or t.ends_on<>e.end_date::date
        or t.duration_days<>t.ends_on-t.starts_on+1
        or t.title_i18n->>'de' is null or t.description_i18n->>'de' is null
        or coalesce(cardinality(e.images),0)=0 or e.slug is null)
      then raise exception 'Dates, currency, photos, translations or native event missing';end if;
      if not exists(select 1 from events where slug='existing-winter' and title='Human title'
        and description='Human description' and images=array['https://example.test/editor.jpg'])
      then raise exception 'Canonical calendar event overwritten';end if;
      payload:=list_tours('{"operator":"Gay-Aktivreisen"}',date '2026-12-16',50,0);
      if (payload->>'total')::int<>20 or jsonb_array_length(payload->'items')<>20
      then raise exception 'Operator listing incomplete';end if;
      payload:=list_tours('{"operator":"Gay-Aktivreisen","available":true}',date '2026-12-16',50,0);
      if (payload->>'total')::int<>18 then raise exception 'Waitlist departures sold as available';end if;
    end$$;
    '''
    apply(checks)
    apply("update tour_departures set description='Editor description' where source_key=" + quote(first['source_key']) + ";create table before_tours as select id,to_jsonb(t) value from tour_departures t;create table before_events as select id,to_jsonb(e) value from events e;")
    apply(sql)
    apply('''do $$begin
      if exists(select 1 from tour_departures t full join before_tours b using(id) where to_jsonb(t) is distinct from b.value)
      or exists(select 1 from events e full join before_events b using(id) where to_jsonb(e) is distinct from b.value)
      then raise exception 'Rerun changed existing records or editorial copy';end if;
    end$$;
    update events set is_public=false where slug='existing-winter';
    set role anon;
    do $$declare payload jsonb;begin
      payload:=list_tours('{"operator":"Gay-Aktivreisen"}',date '2026-12-16',50,0);
      if (payload->>'total')::int<>19 then raise exception 'Private event leaked through listing';end if;
      if exists(select 1 from tour_departures where starts_on=date '2026-12-27')
      then raise exception 'Private departure leaked through table RLS';end if;
    end$$;''')
finally:
    subprocess.run(command + ['-d', 'postgres', '-c', 'drop database ' + database], check=True)
print('PASS: 20 native tours; EUR, photos, EN/DE, waitlists, canonical reuse, RLS and editorial-safe reruns')
