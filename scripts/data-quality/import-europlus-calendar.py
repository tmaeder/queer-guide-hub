#!/usr/bin/env python3
"""Extract Euro+ public calendar. Default: local evidence; --sql emits reviewed staging import."""
import argparse
import base64
import os
import subprocess
import concurrent.futures
import datetime as dt
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import urllib.parse
import urllib.request

SHEET = '1V3nUMjOlvNjC_3IbL4oVIXaHwtPh_N-diR6ciWofCLU'
SOURCE = 'europlus-fetish-calendar'
BASE = f'https://docs.google.com/spreadsheets/u/0/d/{SHEET}/htmlview'
CATEGORIES = {'M': 'mixed-fetish', 'R': 'rubber', 'L': 'leather', 'S': 'sportswear',
              'P': 'puppy', 'D': 'leather-dykes', 'GP': 'pride', 'E': 'eurovision'}


def unwrap(url):
    parsed = urllib.parse.urlparse(url)
    if parsed.hostname in ('www.google.com', 'google.com') and parsed.path == '/url':
        url = urllib.parse.parse_qs(parsed.query).get('q', [''])[0]
    parsed = urllib.parse.urlparse(url)
    return url if parsed.scheme in ('http', 'https') and parsed.hostname else None


class Grid(HTMLParser):
    """Keep spreadsheet coordinates, including merged cells and frozen columns."""
    def __init__(self, html):
        super().__init__()
        self.cells = {}
        self.row = None
        self.col = 0
        self.cell = None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'th':
            match = re.search(r'R(\d+)$', a.get('id', ''))
            self.row = int(match[1]) + 1 if match else None
            self.col = 0
        if tag == 'td':
            self.cell = None
            if self.row is None or 'freezebar' in a.get('class', ''):
                return
            while (self.row, self.col) in self.cells:
                self.col += 1
            self.cell = {'row': self.row, 'col': self.col, 'text': '', 'urls': [],
                         'width': int(a.get('colspan', 1)), 'height': int(a.get('rowspan', 1))}
        if tag == 'a' and self.cell is not None:
            url = unwrap(a.get('href', ''))
            if url and url not in self.cell['urls']:
                self.cell['urls'].append(url)
        if tag == 'br' and self.cell is not None:
            self.cell['text'] += '\n'

    def handle_data(self, text):
        if self.cell is not None:
            self.cell['text'] += text

    def handle_endtag(self, tag):
        if tag == 'td' and self.cell is not None:
            c = self.cell
            c['text'] = c['text'].strip()
            for row in range(c['row'], c['row'] + c['height']):
                for col in range(c['col'], c['col'] + c['width']):
                    self.cells[row, col] = c
            self.col += c['width']
            self.cell = None
        if tag == 'tr':
            self.row = None

    def at(self, row, col):
        return self.cells.get((row, col), {}).get('text', '')

    def originals(self):
        return [c for (r, k), c in self.cells.items() if (r, k) == (c['row'], c['col'])]


def identity(*parts):
    return hashlib.sha256('|'.join(map(str, parts)).encode()).hexdigest()


def calendar(grid, year, gid, lab=False):
    first = sorted(c['col'] for c in grid.originals() if c['row'] == 3 and c['text'] == '1')
    if len(first) != 12:
        raise ValueError(f'{year}/{gid}: expected 12 month day columns, found {len(first)}')
    max_col = max(k for _, k in grid.cells) + 1
    records = []
    for month, (lo, hi) in enumerate(zip(first, first[1:] + [max_col]), 1):
        for day in range(1, 32):
            try:
                date = dt.date(year, month, day).isoformat()
            except ValueError:
                continue
            row = day + 2
            if grid.at(row, lo) != str(day):
                raise ValueError(f'{year}/{month}/{day}: day column mismatch')
            seen = set()
            for col in range(lo + 2, hi):
                c = grid.cells.get((row, col))
                if not c or not c['text'] or (c['row'], c['col']) in seen:
                    continue
                seen.add((c['row'], c['col']))
                category = 'fetish' if lab else CATEGORIES.get(grid.at(2, col))
                records.append({'kind': 'event', 'name': c['text'] if lab else None,
                    'city': 'Berlin' if lab else c['text'], 'country': 'DE' if lab else None,
                    'start_date': date, 'end_date': date, 'category': category,
                    'venue_name': 'Lab.oratory' if lab else None,
                    'urls': c['urls'] or (['http://www.lab-oratory.de/'] if lab else []),
                    'source_url': f'{BASE}#gid={gid}', 'sheet': str(year) + ('Lab' if lab else ''),
                    'cells': [f'{row}:{col}'], 'lab': lab})
    # Same link/city on adjacent days represents one multi-day listing. Category
    # columns can repeat that listing; retain all original cell references.
    grouped = {}
    for r in records:
        key = (r['city'], r['name'], tuple(r['urls']), r['category'])
        if not r['urls'] or lab:
            key += (r['start_date'], r['cells'][0])
        grouped.setdefault(key, []).append(r)
    result = []
    for rows in grouped.values():
        rows.sort(key=lambda x: x['start_date'])
        current = None
        for r in rows:
            gap = (dt.date.fromisoformat(r['start_date']) - dt.date.fromisoformat(current['end_date'])).days if current else 999
            if current and gap <= 1:
                current['end_date'] = max(current['end_date'], r['end_date'])
                current['cells'] += r['cells']
            else:
                current = dict(r)
                result.append(current)
    for r in result:
        r['source_id'] = identity(r['sheet'], r['city'], r['name'], r['start_date'], r['end_date'], r['urls'], r['category'], [] if r['urls'] else r['cells'])
        r['review_reasons'] = ([] if r['name'] else ['Event title absent; source cell contains city only'])
        if not r['urls']:
            r['review_reasons'].append('Original event link absent')
        if lab:
            r['review_reasons'].append('Secondary calendar; confirm date and opening hours with venue')
    return result


def clubs(grid, gid):
    countries = {}
    records = []
    for c in sorted(grid.originals(), key=lambda x: (x['row'], x['col'])):
        col, row = c['col'], c['row']
        if row < 3 or col not in (1, 12, 23, 33) or not c['text']:
            continue
        if c['width'] >= 8:
            countries[col] = c['text']
            continue
        if col not in countries:
            continue
        links = [u for k in range(col, col + 4) for u in grid.cells.get((row, k), {}).get('urls', [])]
        records.append({'kind': 'organization', 'name': c['text'], 'country_label': countries[col],
            'urls': list(dict.fromkeys(links)), 'source_url': f'{BASE}#gid={gid}',
            'cells': [f'{row}:{col}'], 'source_id': identity(countries[col], c['text']),
            'categories': [CATEGORIES[grid.at(2, k)] for k in range(col + 4, col + 10)
                           if grid.at(row, k) == '*' and grid.at(2, k) in CATEGORIES],
            'inactive_signal': grid.at(row, col + 10) == 'Z',
            'review_reasons': ['Confirm organization identity and current activity before publication']})
    return list({r['source_id']: r for r in records}.values())


def sql_for(records):
    payload = json.dumps(records, ensure_ascii=False)
    if '$europlus$' in payload:
        raise ValueError('SQL delimiter in source data')
    return f"""with existing as materialized (select source_entity_id from public.ingestion_staging where source_name='{SOURCE}'), input as (select value r from jsonb_array_elements($europlus${payload}$europlus$::jsonb)),
inserted as (
insert into public.ingestion_staging
(source_type,source_name,source_entity_id,target_table,entity_type,raw_data,normalized_data,payload_hash,
ai_validation_status,ai_validation_result,dedup_status,enrichment_status,review_status,review_notes,disposition)
select '{SOURCE}','{SOURCE}',r->>'source_id',
case when r->>'kind'='event' then 'events' else 'organizations' end,r->>'kind',r,
jsonb_strip_nulls(jsonb_build_object('entityType',r->>'kind','sourceId',r->>'source_id','sourceName','{SOURCE}',
'name',r->>'name','location',jsonb_build_object('city',r->>'city','country',r->>'country'),
'dates',jsonb_build_object('start',r->>'start_date','end',r->>'end_date'),'urls',r->'urls',
'venue_name',r->>'venue_name','metadata',r)),
encode(extensions.digest(r::text,'sha256'),'hex'),'needs_review',
jsonb_build_object('source_import','{SOURCE}','review_reasons',r->'review_reasons'),
'pending','pending','pending_review',(r->'review_reasons')::text,'pending'
from input
where not exists (select 1 from existing s where s.source_entity_id=r->>'source_id')
on conflict do nothing returning id,entity_type),
audit as (insert into public.ingestion_events(staging_id,stage,new_status,actor,payload)
select id,'stage','needs_review','api-importer',jsonb_build_object('source','{SOURCE}','reason','Secondary calendar evidence; publication requires verification') from inserted returning staging_id)
select entity_type,count(*) imported from inserted group by entity_type;
"""


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--apply', action='store_true', help='Import into live review queue; never publishes')
    args = p.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    def fetch(name, url):
        path = args.output / (name + '.html')
        if not path.exists():
            request = urllib.request.Request(url, headers={'User-Agent': 'queer.guide-source-analysis/1.0'})
            path.write_bytes(urllib.request.urlopen(request, timeout=60).read())
        return path.read_text()
    index = fetch('index', BASE)
    tabs = [(json.loads('"'+name+'"'), gid) for name,gid in re.findall(r'items.push\(\{name: "((?:[^"\\]|\\.)*)".*?gid: "(-?\d+)"', index, re.S)]
    selected = [(name,gid) for name,gid in tabs if re.fullmatch(r'20\d\d(?:Lab)?',name) or name=='Clubs/Associations List']
    if len(selected) != 13:
        raise ValueError(f'Expected 13 canonical data tabs, found {selected}')
    def extract(pair):
        name,gid=pair
        grid=Grid(fetch(gid, BASE+'/sheet?headers=true&gid='+gid))
        rows=clubs(grid,gid) if name=='Clubs/Associations List' else calendar(grid,int(name[:4]),gid,name.endswith('Lab'))
        return name,rows
    records=[];counts={}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for name,rows in pool.map(extract,selected):
            counts[name]=len(rows);records+=rows
    (args.output/'records.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
    summary={'source':BASE,'tabs':counts,'records':len(records),'events':sum(r['kind']=='event' for r in records),
             'organizations':sum(r['kind']=='organization' for r in records),
             'missing_event_title':sum(r['kind']=='event' and not r['name'] for r in records),
             'excluded_tabs':[name for name,gid in tabs if 'W-E' in name],
             'publication':'Review required; source calendar lacks event titles, times, and authoritative verification'}
    (args.output/'summary.json').write_text(json.dumps(summary,indent=2))
    for i in range(0,len(records),150):
        (args.output/f'import-{i//150:03}.sql').write_text(sql_for(records[i:i+150]))
    print(json.dumps(summary,indent=2), flush=True)
    if args.apply:
        token = os.environ.get('SUPABASE_PAT')
        if not token:
            raw = subprocess.check_output(['security', 'find-generic-password', '-s', 'Supabase CLI', '-w'], text=True).strip()
            token = base64.b64decode(raw.removeprefix('go-keyring-base64:')).decode()
        def query_database(query):
            request = urllib.request.Request('https://api.supabase.com/v1/projects/xqeacpakadqfxjxjcewc/database/query',
                data=json.dumps({'query': query}).encode(),
                headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'}, method='POST')
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.load(response)
        run_id = query_database("insert into public.pipeline_runs(pipeline_name,status,started_at,context) values ('europlus-fetish-calendar-import','running',now(),'{\"mode\":\"review-only source import\"}'::jsonb) returning id")[0]['id']
        (args.output/'run-id.txt').write_text(run_id)
        receipts = []
        try:
            for path in sorted(args.output.glob('import-*.sql')):
                query = path.read_text().replace('(source_type,source_name,', '(pipeline_run_id,source_type,source_name,')
                query = query.replace("select 'europlus-fetish-calendar','europlus-fetish-calendar',", f"select '{run_id}'::uuid,'europlus-fetish-calendar','europlus-fetish-calendar',")
                result = query_database(query)
                receipts.append({'batch': path.name, 'result': result, 'pipeline_run_id': run_id})
                (args.output/'receipts.json').write_text(json.dumps(receipts,indent=2))
                print(path.name, json.dumps(result), flush=True)
            query_database(f"update public.pipeline_runs set status='completed',completed_at=now(),items_total={len(records)},items_processed={len(records)},items_succeeded={len(records)} where id='{run_id}'")
        except Exception:
            query_database(f"update public.pipeline_runs set status='failed',completed_at=now(),error_message='Source import interrupted; see local receipts' where id='{run_id}'")
            raise

if __name__=='__main__':
    main()
