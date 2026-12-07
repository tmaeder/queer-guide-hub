#!/usr/bin/env python3
"""Check the exact ten-row editorial repair and concurrent-edit exclusions."""
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
migration_files = sorted((ROOT / 'supabase/migrations').glob('*_destination_guide_introductions*.sql'))
assert migration_files, 'No destination editorial migrations found'
for migration_file in migration_files:
    migration = migration_file.read_text()
    seed = json.loads(migration.split('$guides$')[1])
    assert len(seed) == len({r['id'] for r in seed}) == len({r['slug'] for r in seed}) == 10
    rows = []
    for s in seed:
        assert hashlib.md5(s['old_description'].encode()).hexdigest() == s['old_hash']
        rows.append(dict(id=s['id'], slug=s['slug'], description=s['old_description'],
            editorial_hook=s['old_hook'], description_i18n={'fr': 'Texte conservé', 'en': s['old_description']},
            field_provenance={'description': {'value': 'Previous evidence', 'source': 'prior-source'},
                'editorial_hook': {'value': s['old_hook'], 'source': 'prior-hook'}},
            seo_indexable=True, duplicate_of_id=None, shell_status='real', updated_at='2026-01-01', marker=s['slug']))
    changes = [dict(id='00000000-0000-0000-0000-000000000001'), dict(slug='namesake'),
        dict(description='Concurrent editorial change'), dict(editorial_hook='Concurrent hook change'),
        dict(seo_indexable=False), dict(duplicate_of_id='00000000-0000-0000-0000-000000000002'),
        dict(shell_status='ghost'), dict(shell_status='merged')]
    for i, change in enumerate(changes):
        row = copy.deepcopy(rows[0]); row.update(change); row['marker'] = f'control-{i}'; rows.append(row)

    with tempfile.TemporaryDirectory(prefix='qg-destination-guides-') as directory:
        data = Path(directory) / 'db'
        subprocess.run([str(PG/'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
        control = [str(PG/'pg_ctl'), '-D', str(data), '-l', directory+'/pg.log']
        subprocess.run(control+['-o', f'-k {directory} -p 55497 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
        def sql(q):
            r = subprocess.run([str(PG/'psql'), '-h', directory, '-p', '55497', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'], input=q, text=True, capture_output=True)
            assert r.returncode == 0, r.stderr
            return r.stdout.strip()
        def snapshot():
            return json.loads(sql('select jsonb_agg(to_jsonb(c) order by marker) from public.cities c'))
        try:
            # Reproduce capped-snapshot parent loss with the actual derive trigger.
            sql("""create table public.continents(id uuid primary key,name text);
    create table public.regions(id uuid primary key,name text,continent_id uuid);
    create table public.countries(id uuid primary key,name text,slug text,seo_indexable boolean,region_id uuid,continent_id uuid);
    create table public.geo_places(id uuid primary key,place_type text,parent_id uuid,parent_type text,name text,slug text,seo_indexable boolean,country_id uuid,city_id uuid,safety_gated boolean,updated_at timestamptz);
    insert into public.continents values('00000000-0000-0000-0000-000000000010','Public continent');
    insert into public.regions values('00000000-0000-0000-0000-000000000011','Public region','00000000-0000-0000-0000-000000000010');
    insert into public.countries values('00000000-0000-0000-0000-000000000012','Public country','public-country',true,'00000000-0000-0000-0000-000000000011',null);
    insert into public.geo_places(id,place_type,name) values('00000000-0000-0000-0000-000000000010','continent','Existing authoritative name');""")
            derive = (ROOT/'supabase/migrations/20260725112137_geo_places_spine.sql').read_text()
            derive = derive[derive.index('create or replace function public.geo_places_derive()'):]
            sql(derive[:derive.index('$$;')+3])
            sql('create trigger derive before insert or update on public.geo_places for each row execute function public.geo_places_derive();')
            child = "insert into public.geo_places(id,place_type,parent_id,name) values('00000000-0000-0000-0000-000000000013','city','00000000-0000-0000-0000-000000000012','Sampled city');"
            try:
                sql(child)
            except AssertionError as error:
                assert 'parent' in str(error) and 'not found' in str(error)
            else:
                raise AssertionError('Missing parent was accepted')
            parent_seed = subprocess.run(['node','scripts/ci/seed-city-refresh-migration.mjs','geo-parents'],
                cwd=ROOT, env={**os.environ,'DB_URL':'postgresql://127.0.0.1/postgres'},
                text=True,capture_output=True,check=True).stdout
            sql(parent_seed)
            sql(child)
            assert sql("select country_id from public.geo_places where place_type='city'") == '00000000-0000-0000-0000-000000000012'
            assert sql("select name from public.geo_places where place_type='continent'") == 'Existing authoritative name'
            spine_before = sql('select jsonb_agg(to_jsonb(g) order by id) from public.geo_places g')
            sql(parent_seed)
            assert sql('select jsonb_agg(to_jsonb(g) order by id) from public.geo_places g') == spine_before
            columns = 'id uuid,slug text,name text,description text,editorial_hook text,description_i18n jsonb,field_provenance jsonb,seo_indexable boolean,duplicate_of_id uuid,shell_status text,updated_at timestamptz,marker text'
            sql(f'create table public.cities ({columns});')
            sql('insert into public.cities select * from jsonb_to_recordset($rows$'+json.dumps(rows)+'$rows$::jsonb) as r('+columns+');')
            before = snapshot()
            sql('begin;'+migration+'commit;')
            after = snapshot()
            controls = lambda values: [r for r in values if r['marker'].startswith('control-')]
            assert controls(before) == controls(after), 'Concurrent/hidden/namesake rows changed'
            for s in seed:
                row = next(r for r in after if r['marker'] == s['slug'])
                assert row['description'] == s['description'] and row['editorial_hook'] == s['hook']
                assert row['description_i18n'] == {'fr': 'Texte conservé', 'en': s['description']}
                proof = row['field_provenance']['description']
                assert proof['value'] == s['description'] and proof['source_urls'] == s['sources']
                assert proof['previous']['value'] == s['old_description']
                assert proof['previous']['provenance']['source'] == 'prior-source'
                if migration_file.name.endswith(('_destination_guide_introductions_batch3.sql', '_destination_guide_introductions_batch4.sql', '_destination_guide_introductions_batch5.sql', '_destination_guide_introductions_batch6.sql', '_destination_guide_introductions_batch7.sql', '_destination_guide_introductions_batch8.sql')):
                    assert row['field_provenance']['editorial_hook']['previous'] == {
                        'value': s['old_hook'],
                        'provenance': {'value': s['old_hook'], 'source': 'prior-hook'}}
                assert row['seo_indexable'] is True
            sql('begin;'+migration+'commit;')
            assert snapshot() == after, 'Replay changed rows'
            print(migration_file.name + ': PASS: public parent recovery with native trigger, ten exact subjects, eight negative controls, provenance, translations and replay')
            if migration_file.name.endswith('_destination_guide_introductions_batch8.sql'):
                index_file = next((ROOT/'supabase/migrations').glob('*_researched_destination_discovery_index.sql'))
                index_sql = index_file.read_text()
                sql('begin;'+index_sql+'commit;')
                assert snapshot() == after, 'Lookup index changed city data'
                sql("insert into public.cities(id,slug,name,field_provenance,seo_indexable,shell_status) select md5('scale-city-'||n)::uuid,'scale-city-'||n,'Scale city '||n,'{\"description\":{\"source\":\"legacy\"}}'::jsonb,true,'real' from generate_series(1,20000) n;")
                sql('analyze public.cities;')
                lookup = "select name,slug from public.cities where slug is not null and seo_indexable=true and duplicate_of_id is null and shell_status not in ('ghost','merged') and field_provenance->'description'->>'source'=$1 order by name,slug limit 100"
                plan = sql("set plan_cache_mode=force_generic_plan;prepare researched(text) as "+lookup+";explain (format json) execute researched('editorial-primary-sources');")
                assert 'cities_researched_guides_lookup_idx' in plan, 'Generic lookup plan missed expression index'
                assert len(json.loads(sql("select jsonb_agg(r) from ("+lookup.replace('$1',"'editorial-primary-sources'")+") r"))) == 10
                sql('begin;'+index_sql+'commit;')
                print(index_file.name + ': PASS: no data changes, 20,000 distractors, public lookup, generic indexed plan and replay')
            if migration_file.name.endswith('_destination_guide_introductions_batch3.sql'):
                for repair_file in sorted((ROOT/'supabase/migrations').glob('*_destination_venue_location_repair*.sql')):
                    repair = repair_file.read_text()
                    subject = json.loads(repair.split('$location$')[1])[0]
                    original = dict(subject['before'], id=subject['id'], slug=subject['slug'],
                        updated_at=subject['old_updated_at'], marker='subject')
                    for key, value in {'state': 'England', 'timezone': 'Europe/London',
                        'category': 'club', 'data_source': 'fixture-source', 'external_id': 'fixture-id',
                        'accessibility_notes': 'Preserve access note', 'accessibility_attributes': []}.items():
                        original.setdefault(key, value)
                    exclusions = [dict(id='00000000-0000-0000-0000-000000000001'),
                        dict(slug='namesake'), dict(description='Concurrent text'),
                        dict(latitude=54), dict(city_id=None), dict(queer_village_id=(
                            None if original['queer_village_id'] is not None else '00000000-0000-0000-0000-000000000003')),
                        dict(website='https://example.org/'), dict(verified=True),
                        dict(seo_indexable=False), dict(safety_gated=True),
                        dict(duplicate_of_id='00000000-0000-0000-0000-000000000002'),
                        dict(review_status='archived'), dict(updated_at='2026-12-04'),
                        dict(description_i18n={'fr': 'Concurrent translation'})]
                    venue_rows = [original]
                    for i, change in enumerate(exclusions):
                        assert any(original.get(key) != value for key, value in change.items()), 'Exclusion must change guarded data'
                        row = copy.deepcopy(original); row.update(change); row['marker'] = f'control-{i}'
                        venue_rows.append(row)
                    venue_columns = ('id uuid,slug text,name text,city text,city_id uuid,queer_village_id uuid,'
                        'address text,postal_code text,latitude numeric,longitude numeric,website text,'
                        'description text,description_i18n jsonb,enrichment_status jsonb,country_id uuid,'
                        'verified boolean,seo_indexable boolean,safety_gated boolean,duplicate_of_id uuid,'
                        'review_status text,closed_at timestamptz,updated_at timestamptz,marker text,'
                        'state text,timezone text,data_source text,external_id text,category text,'
                        'accessibility_notes text,accessibility_attributes text[]')
                    sql('drop table if exists public.venues;create table public.venues ('+venue_columns+');')
                    sql('insert into public.venues select * from jsonb_to_recordset($rows$'+json.dumps(venue_rows)+'$rows$::jsonb) as v('+venue_columns+');')
                    venue_snapshot = lambda: json.loads(sql('select jsonb_agg(to_jsonb(v) order by marker) from public.venues v'))
                    venue_before = venue_snapshot()
                    sql('begin;'+repair+'commit;')
                    venue_after = venue_snapshot()
                    assert controls(venue_before) == controls(venue_after), 'Protected location changed'
                    fixed = next(r for r in venue_after if r['marker'] == 'subject')
                    baseline = next(r for r in venue_before if r['marker'] == 'subject')
                    assert fixed['city_id'] == subject.get('after', {}).get('city_id') and fixed['queer_village_id'] is None
                    expected = {
                        'ashdene-naturist-club': {'city': 'Brighouse', 'postal_code': 'HX5 9JB',
                            'latitude': 53.699120, 'longitude': -1.817650, 'website': 'https://www.ashdene.club/'},
                        'burtons-grill-and-bar': {'city': 'Riverdale Park', 'state': 'Maryland',
                            'timezone': 'America/New_York', 'postal_code': '20737',
                            'latitude': 38.9699609, 'longitude': -76.937281,
                            'website': 'https://burtonsgrill.com/locations/md/riverdale-park/'},
                        'anemomilos': {}, 'naga-bar': {}, 'ao-phai': {},
                        'cafe-eclipse': {'city': 'Lowell', 'postal_code': '01852',
                            'website': 'https://www.cafeeclipse.com/'},
                    }[subject['slug']]
                    for key, value in expected.items():
                        assert fixed[key] == value, 'Wrong source-bound fact: '+key
                    changed = set(expected) | {'city_id','queer_village_id','enrichment_status','updated_at'}
                    if subject['slug'] == 'ashdene-naturist-club':
                        assert 'Calderdale' in fixed['description'] and 'Manchester' not in fixed['description']
                        changed.add('description')
                    assert fixed['enrichment_status']['editorial_location_repair']['previous'] == subject['before']
                    for key in baseline.keys()-changed:
                        assert fixed[key] == baseline[key], 'Unrelated venue field changed: '+key
                    sql('begin;'+repair+'commit;')
                    assert venue_snapshot() == venue_after, 'Location replay changed rows'
                    print(repair_file.name + ': PASS: exact source-bound location, 14 exclusions, evidence, unrelated fields and replay')
            if migration_file.name.endswith('_destination_guide_introductions_batch5.sql'):
                for quarantine_file in sorted((ROOT/'supabase/migrations').glob('*_destination_venue_identity_quarantine*.sql')):
                    quarantine = quarantine_file.read_text()
                    subject = json.loads(quarantine.split('$identity$')[1])[0]
                    original = dict(subject['before'], id=subject['id'], slug=subject['slug'],
                        updated_at=subject['old_updated_at'], marker='subject',
                        category='restaurant', phone_e164='+17877225205',
                        tomtom_data={'address': {'countryCode': 'ES', 'municipality': 'Malaga'},
                            'position': {'lat': 36.72042, 'lon': -4.41807}})
                    exclusions = [dict(id='00000000-0000-0000-0000-000000000001'),
                        dict(slug='namesake'), dict(description='Concurrent text'), dict(city_id=None),
                        dict(website='https://example.org/'), dict(verified=True),
                        dict(seo_indexable=False), dict(safety_gated=True),
                        dict(duplicate_of_id='00000000-0000-0000-0000-000000000002'),
                        dict(review_status='archived'), dict(updated_at='2026-12-04'),
                        dict(queer_village_id=(None if original['queer_village_id'] is not None else '00000000-0000-0000-0000-000000000003')), dict(country='ES'), dict(tomtom_id='different-capture')]
                    venue_rows = [original]
                    for i, change in enumerate(exclusions):
                        row = copy.deepcopy(original); row.update(change); row['marker'] = f'control-{i}'
                        venue_rows.append(row)
                    venue_columns = ('id uuid,slug text,name text,city text,city_id uuid,queer_village_id uuid,'
                        'address text,postal_code text,latitude numeric,longitude numeric,website text,'
                        'description text,description_i18n jsonb,enrichment_status jsonb,country text,country_id uuid,'
                        'verified boolean,seo_indexable boolean,seo_deindex_reason text,needs_attention boolean,'
                        'safety_gated boolean,duplicate_of_id uuid,review_status text,closed_at timestamptz,'
                        'updated_at timestamptz,marker text,state text,timezone text,data_source text,'
                        'tomtom_id text,organization_id uuid,category text,phone_e164 text,tomtom_data jsonb')
                    sql('drop table if exists public.venues;create table public.venues ('+venue_columns+');')
                    sql('insert into public.venues select * from jsonb_to_recordset($rows$'+json.dumps(venue_rows)+'$rows$::jsonb) as v('+venue_columns+');')
                    venue_snapshot = lambda: json.loads(sql('select jsonb_agg(to_jsonb(v) order by marker) from public.venues v'))
                    venue_before = venue_snapshot()
                    sql('begin;'+quarantine+'commit;')
                    venue_after = venue_snapshot()
                    assert controls(venue_before) == controls(venue_after), 'Identity quarantine changed protected rows'
                    fixed = next(r for r in venue_after if r['marker'] == 'subject')
                    baseline = next(r for r in venue_before if r['marker'] == 'subject')
                    assert fixed['seo_indexable'] is False and fixed['seo_deindex_reason'] == 'identity_conflict'
                    assert fixed['needs_attention'] is True and fixed['queer_village_id'] is None
                    proof = fixed['enrichment_status']['editorial_identity_quarantine']
                    assert proof['previous'] == subject['before'] and proof['status'] == 'needs_review'
                    assert proof['provider_capture'] == {'tomtom_id': original['tomtom_id'],
                        'country': 'ES', 'municipality': 'Malaga', 'position': original['tomtom_data']['position']}
                    changed = {'seo_indexable','seo_deindex_reason','needs_attention','queer_village_id','enrichment_status','updated_at'}
                    for key in baseline.keys()-changed:
                        assert fixed[key] == baseline[key], 'Identity quarantine rewrote evidence: '+key
                    sql('begin;'+quarantine+'commit;')
                    assert venue_snapshot() == venue_after, 'Identity quarantine replay changed rows'
                    print(quarantine_file.name + ': PASS: exact identity quarantine, 14 exclusions, original facts and captures preserved, replay')
        finally:
            subprocess.run(control+['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
