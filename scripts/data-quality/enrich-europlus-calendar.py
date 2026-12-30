#!/usr/bin/env python3
"""Fetch linked source evidence and prepare Euro+ calendar verification plans."""
import argparse
import base64
import concurrent.futures
import datetime as dt
import hashlib
import html
from html.parser import HTMLParser
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import threading
import urllib.error
import urllib.parse
import urllib.request

SOURCE = 'europlus-fetish-calendar'
PROJECT = 'xqeacpakadqfxjxjcewc'
OUT = Path('/Users/tobiasmaeder/queer-guide-hub/outputs/europlus-calendar-20261216')


def database(query):
    token = os.environ.get('SUPABASE_PAT')
    if not token:
        raw = subprocess.check_output(['security', 'find-generic-password', '-s', 'Supabase CLI', '-w'], text=True).strip()
        token = base64.b64decode(raw.removeprefix('go-keyring-base64:')).decode()
    request = urllib.request.Request(f'https://api.supabase.com/v1/projects/{PROJECT}/database/query',
        data=json.dumps({'query': query}).encode(), headers={'Authorization': 'Bearer '+token, 'Content-Type':'application/json'}, method='POST')
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def key_url(url):
    p = urllib.parse.urlsplit(url)
    query = [(k,v) for k,v in urllib.parse.parse_qsl(p.query,keep_blank_values=True)
             if k not in ('img_index','igsh','igshid','fbclid') and not k.startswith('utm_')]
    return urllib.parse.urlunsplit((p.scheme,p.netloc.lower(),p.path.rstrip('/'),urllib.parse.urlencode(query),''))


class Evidence(HTMLParser):
    def __init__(self, html):
        super().__init__(); self.meta={}; self.text=[]; self.ld=[]; self.skip=0; self.ld_on=False; self.buffer=''; self.feed(html)
    def handle_starttag(self,t,attrs):
        a=dict(attrs)
        if t=='meta':self.meta[a.get('property',a.get('name',''))]=a.get('content','')
        if t in ('script','style'):
            self.skip+=1
            if a.get('type')=='application/ld+json':self.ld_on=True;self.buffer=''
    def handle_data(self,d):
        if self.ld_on:self.buffer+=d
        if not self.skip and d.strip():self.text.append(d.strip())
    def handle_endtag(self,t):
        if t in ('script','style'):
            self.skip=max(0,self.skip-1)
            if self.ld_on:
                try:self.ld.append(json.loads(self.buffer))
                except ValueError:pass
                self.ld_on=False


def public_url(url):
    p=urllib.parse.urlsplit(url)
    if p.scheme not in ('http','https') or not p.hostname or p.username or p.password:
        raise ValueError('Invalid public URL')
    for item in socket.getaddrinfo(p.hostname,p.port or (443 if p.scheme=='https' else 80)):
        if not ipaddress.ip_address(item[4][0]).is_global:raise ValueError('Non-public address')


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        public_url(newurl)
        return super().redirect_request(req,fp,code,msg,headers,newurl)


def fetch_all(records, local=False):
    cache=OUT/('linked-local-evidence' if local else 'linked-evidence');cache.mkdir(exist_ok=True)
    urls=sorted({key_url(u) for r in records for u in r['urls']})
    gates={};failures={};lock=threading.Lock()
    def fetch(url):
        path=cache/(hashlib.sha256(url.encode()).hexdigest()+'.json')
        if path.exists():return json.loads(path.read_text())
        host=urllib.parse.urlsplit(url).hostname
        with lock:gate=gates.setdefault(host,threading.Semaphore(4))
        result={'url':url,'retrieved_at':dt.datetime.now(dt.timezone.utc).isoformat()}
        with gate:
            try:
                with lock:limited=failures.get(host,0)>=5
                if limited:raise ValueError('host_blocked_or_rate_limited')
                public_url(url)
                if local:
                    req=urllib.request.Request('http://127.0.0.1:3002/v2/scrape',data=json.dumps({'url':url,'formats':['rawHtml','markdown']}).encode(),headers={'Content-Type':'application/json'})
                    with urllib.request.urlopen(req,timeout=70) as response:document=json.load(response)
                    if not document.get('success'):raise ValueError(document.get('error','local_scrape_failed'))
                    doc=document.get('data',{});body=doc.get('rawHtml')
                    if not body:raise ValueError('local_source_html_missing')
                    data=body.encode();p=Evidence(body);metadata=doc.get('metadata',{})
                    result.update({'status':metadata.get('statusCode',200),'final_url':metadata.get('sourceURL',url),
                        'sha256':hashlib.sha256(data).hexdigest(),'meta':p.meta,'text':p.text[:12000],'jsonld':p.ld,
                        'local_firecrawl':True,'markdown':doc.get('markdown','')})
                else:
                    req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 (compatible; QueerGuideSourceVerification/1.0)','Accept-Language':'en,en-US;q=0.9'})
                    with urllib.request.build_opener(SafeRedirect()).open(req,timeout=20) as response:
                        data=response.read(3_000_001)
                        if len(data)>3_000_000:raise ValueError('response_too_large')
                        html=data.decode(errors='replace');p=Evidence(html)
                        result.update({'status':response.status,'final_url':response.url,'sha256':hashlib.sha256(data).hexdigest(),
                            'meta':p.meta,'text':p.text[:12000],'jsonld':p.ld})
            except Exception as e:
                result['error']=str(e)
                if isinstance(e,urllib.error.HTTPError) and e.code in (403,429):
                    with lock:failures[host]=failures.get(host,0)+1
        path.write_text(json.dumps(result,ensure_ascii=False))
        return result
    results=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=3 if local else 16) as pool:
        for result in pool.map(fetch,urls):
            results.append(result)
            if len(results)%(10 if local else 100)==0:print(f'Fetched/classified {len(results)}/{len(urls)}',flush=True)
    (OUT/('linked-local-evidence.json' if local else 'linked-evidence.json')).write_text(json.dumps(results,ensure_ascii=False))
    print(json.dumps({'urls':len(urls),'successful':sum(r.get('status')==200 for r in results),'failures':sum('error' in r for r in results)},indent=2),flush=True)


def snapshot():
    queries={
      'staging':f"select id,raw_data,normalized_data,disposition,review_status,target_record_id from public.ingestion_staging where source_name='{SOURCE}' order by id",
      'events':"select id,title,start_date,end_date,city,country,venue_id,venue_name,website,ticket_url,timezone,status,slug from public.events where duplicate_of_id is null",
      'event-sources':"select event_id,source_slug,source_entity_id,source_url from public.event_sources where source_url is not null",
      'organizations':"select id,name,slug,website,social,country_id,status,roles from public.organizations where duplicate_of_id is null",
      'countries':"select id,name,code from public.countries where duplicate_of_id is null",
      'venues':"select id,name,city,country,city_id,country_id,latitude,longitude,address,timezone from public.venues where duplicate_of_id is null and (name ilike '%lab.oratory%' or name ilike '%underground%' or name ilike '%newcastle%eagle%')"}
    for name,query in queries.items():
        rows=database(query);(OUT/(name+'-snapshot.json')).write_text(json.dumps(rows,ensure_ascii=False));print('Snapshot',name,len(rows),flush=True)


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--fetch',action='store_true');p.add_argument('--snapshot',action='store_true');p.add_argument('--local',action='store_true');p.add_argument('--urls-file',type=Path);args=p.parse_args()
    records=json.loads((OUT/'records.json').read_text())
    if args.urls_file:records=[{'urls':json.loads(args.urls_file.read_text())}]
    if args.snapshot:snapshot()
    if args.fetch:fetch_all(records,local=args.local)

if __name__=='__main__':main()

# Verification helpers are importable for tests and the review/publish runner.
import unicodedata
from zoneinfo import ZoneInfo


def name_key(value):
    value=unicodedata.normalize('NFKD',html.unescape(value or ''))
    return ''.join(c.lower() for c in value if c.isalnum())


def source_caption(evidence):
    meta=evidence.get('meta',{})
    title=meta.get('og:title','')
    match=re.search(r'on Instagram:\s*["“](.*)',title,re.S)
    if match:return match[1].rstrip('"” ')
    desc=meta.get('og:description',meta.get('description',''))
    match=re.search(r' on \w+ \d{1,2}, \d{4}:\s*["“](.*)',desc,re.S)
    return match[1].rstrip('"”. ') if match else ''


def explicit_dates(text):
    dates=set()
    for pattern,order in [(r'\b(20\d\d)-(\d{1,2})-(\d{1,2})\b',(0,1,2)),
                          (r'\b(\d{1,2})[.](\d{1,2})[.](20\d\d)\b',(2,1,0))]:
        for match in re.finditer(pattern,text):
            try:dates.add(dt.date(*(int(match[i+1]) for i in order)).isoformat())
            except ValueError:pass
    months='January February March April May June July August September October November December'.split()
    for i,month in enumerate(months,1):
        for pattern in [rf'\b(\d{{1,2}})(?:st|nd|rd|th)?\s+{month}\s*,?\s*(20\d\d)\b',
                        rf'\b{month}\s+(\d{{1,2}})(?:st|nd|rd|th)?\s*,?\s*(20\d\d)\b']:
            for match in re.finditer(pattern,text,re.I):
                try:dates.add(dt.date(int(match[2]),i,int(match[1])).isoformat())
                except ValueError:pass
    return dates


def title_proposal(caption):
    first=caption.split('\n')[0].strip(' \t"“”')
    first=re.sub(r'^[^\w]+','',first)
    declaration=re.match(r'^(.{3,65}?)\s+(?:is|ist|est)\s+(?:a |an |eine? |une? )',first,re.I)
    if declaration:return declaration[1].strip()
    if len(first)<4 or len(first)>90 or len(first.split())>12:return None
    if re.match(r'^(we|join|come|thank|our|save|this|last|see|ready|reminder|announcement|new event|new dates|tickets|hello|hey|don.t|next|the next|who|where|when)\b',first,re.I):return None
    letters=[c for c in first if c.isalpha()]
    if len(letters)<4 or sum(c.isupper() for c in letters)/len(letters)<0.65:return None
    return first.strip()


def flatten_jsonld(value):
    if isinstance(value,list):
        for item in value:yield from flatten_jsonld(item)
    elif isinstance(value,dict):
        yield value
        for child in value.values():
            if isinstance(child,(dict,list)):yield from flatten_jsonld(child)


def local_day(value,timezone=None):
    try:
        parsed=dt.datetime.fromisoformat(value.replace('Z','+00:00'))
        if timezone and parsed.tzinfo:
            offset=re.fullmatch(r'UTC([+-]\d{1,2})',timezone)
            zone=dt.timezone(dt.timedelta(hours=int(offset[1]))) if offset else ZoneInfo(timezone)
            parsed=parsed.astimezone(zone)
        return parsed.date().isoformat()
    except KeyError:return None
    except (ValueError,AttributeError):return (value or '')[:10]


def match_existing(record,events):
    """Only full identity agreement can link records; same-day namesakes stay held."""
    matches=[]
    for event in events:
        if name_key(record.get('name'))!=name_key(event.get('title')):continue
        if name_key(record.get('city'))!=name_key(event.get('city')):continue
        if record.get('country') and record['country']!=event.get('country'):continue
        if record['start_date']!=local_day(event['start_date'],event.get('timezone')):continue
        if record.get('venue_id') and event.get('venue_id') and record['venue_id']!=event['venue_id']:continue
        if record.get('venue_name') and event.get('venue_name') and name_key(record['venue_name'])!=name_key(event['venue_name']):continue
        matches.append(event)
    return matches
