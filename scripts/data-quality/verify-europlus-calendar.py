#!/usr/bin/env python3
"""Build evidence-based Euro+ enrichment, deduplication, and publication plans."""
import argparse
from collections import defaultdict,Counter
from difflib import SequenceMatcher
import datetime as dt
import gzip
import html
import importlib.util
import json
from pathlib import Path
import re
import sys
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('enrich',Path(__file__).with_name('enrich-europlus-calendar.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
OUT=m.OUT
ZONES={'GB':'Europe/London','DE':'Europe/Berlin','FR':'Europe/Paris','NL':'Europe/Amsterdam',
       'BE':'Europe/Brussels','IT':'Europe/Rome','SE':'Europe/Stockholm','FI':'Europe/Helsinki',
       'DK':'Europe/Copenhagen','CH':'Europe/Zurich','AT':'Europe/Vienna','IE':'Europe/Dublin',
       'PL':'Europe/Warsaw','CZ':'Europe/Prague','SK':'Europe/Bratislava','NO':'Europe/Oslo','GR':'Europe/Athens'}
ALIASES={'ENGLAND':'GB','SCOTLAND':'GB','WALES':'GB','NORTHERN IRELAND':'GB','USA':'US','UK':'GB',
         'THE NETHERLANDS':'NL','CZECH REPUBLIC':'CZ','RUSSIA':'RU','TAIWAN':'TW'}


def plain(html):
    return ' '.join(m.Evidence(html).text).strip()


def lab_schedule(html):
    records=[]
    for block in re.split(r'(?=<div\b[^>]*itemscope[^>]*itemtype=["\']https?://schema.org/Event)',html):
        start=re.search(r'itemprop=["\']startDate["\'][^>]*content=["\']([^"\']+)',block)
        name=re.search(r'<div[^>]*itemprop=["\']name["\'][^>]*>(.*?)</div>',block,re.S)
        if not start or not name:continue
        title=plain(name[1])
        if title=='CLOSED' or 'T' not in start[1]:continue
        link=re.search(r'href=["\']([^"\']+)',name[1])
        desc=re.search(r'<span[^>]*itemprop=["\']description["\'][^>]*>(.*?)</span>',block,re.S)
        when=dt.datetime.fromisoformat(start[1]).replace(tzinfo=m.ZoneInfo('Europe/Berlin')).isoformat()
        records.append({'name':title,'start':when,'description':plain(desc[1]) if desc else None,
                        'url':link[1] if link else 'https://www.lab-oratory.de/'})
    return records


def matches_domain(url, domain):
    host = (m.urllib.parse.urlsplit(url).hostname or "").rstrip(".")
    return host == domain or host.endswith("." + domain)


def usable_local_evidence(evidence):
    if evidence.get("status")!=200 or not evidence.get("local_firecrawl"):return False
    if matches_domain(evidence["url"], "instagram.com"):
        return bool(m.source_caption(evidence))
    return bool(evidence.get("text") or evidence.get("jsonld"))


def separate_occurrences(existing, proposed):
    if SequenceMatcher(None,m.name_key(existing['title']),m.name_key(proposed['name'])).ratio()>=0.82:return False
    try:
        start=dt.datetime.fromisoformat(existing['start_date'])
        end=dt.datetime.fromisoformat(existing['end_date'])
        next_start=dt.datetime.fromisoformat(proposed['start_date'])
        return start.tzinfo is not None and end.tzinfo is not None and next_start.tzinfo is not None and start<end<=next_start
    except (TypeError,ValueError,KeyError):return False


def plan(require_local=False):
    load=lambda name:json.loads((OUT/name).read_text())
    records=load('records.json');events=load('events-snapshot.json');organizations=load('organizations-snapshot.json')
    stages={r['raw_data']['source_id']:r for r in load('staging-snapshot.json')}
    countries=load('countries-snapshot.json');country_codes={m.name_key(c['name']):c['code'] for c in countries}
    country_ids={c['code']:c['id'] for c in countries}
    country_code=lambda label:ALIASES.get((label or '').upper()) or country_codes.get(m.name_key(label))
    evidence={m.key_url(r['url']):r for p in (OUT/'linked-evidence').glob('*.json') for r in [json.loads(p.read_text())]}
    local_evidence={m.key_url(r['url']):r for p in (OUT/'linked-local-evidence').glob('*.json') for r in [json.loads(p.read_text())]}
    local_evidence.update({m.key_url(r['url']):r for p in (OUT/'official-times-evidence').glob('*.json') for r in [json.loads(p.read_text())]})
    local_success={u for u,r in local_evidence.items() if usable_local_evidence(r)}
    evidence.update({u:r for u,r in local_evidence.items() if u in local_success})
    extra={m.key_url(r['url']):r for p in (OUT/'verified-source-pages').glob('*.json') for r in [json.loads(p.read_text())]}
    event_index=defaultdict(list);org_index=defaultdict(list);city_day_index=defaultdict(list);org_domains=defaultdict(list)
    for e in events:
        day=m.local_day(e['start_date'],e['timezone']);event_index[(m.name_key(e['title']),m.name_key(e['city']),day)].append(e);city_day_index[(m.name_key(e['city']),day)].append(e)
    for o in organizations:
        org_index[(m.name_key(o['name']),o['country_id'])].append(o)
        if o.get('website'):org_domains[m.urllib.parse.urlsplit(o['website']).hostname].append(o)
    lab_venue=next(v for v in load('venues-snapshot.json') if m.name_key(v['name'])=='laboratory' and v['city']=='Berlin')
    lab_html=Path('/tmp/euro-source-2.html').read_text();labs=lab_schedule(lab_html)
    lab_index={(r['start'][:10],m.name_key(r['name'])):r for r in labs}
    rules_path=OUT/'reviewed-caption-rules.json'
    reviewed_rules=json.loads(rules_path.read_text()) if rules_path.exists() else {}
    flyer_path=OUT/'reviewed-flyer-rules.json'
    flyer_rules=json.loads(flyer_path.read_text()) if flyer_path.exists() else {}
    flyer_evidence={m.key_url(x['url']):x for x in json.loads((OUT/'flyer-ocr.json').read_text())} if (OUT/'flyer-ocr.json').exists() else {}
    provenance_file=OUT/'lab-primary-provenance.json'
    prior_lab={x['event_id']:x for x in json.loads(provenance_file.read_text())} if provenance_file.exists() else {}
    results=[]
    for original in records:
        r=dict(original);stage=stages[r['source_id']]
        decision={'staging_id':stage['id'],'source_id':r['source_id'],'kind':r['kind'],'verified':False,'reason':'No independently verified event identity and date'}
        if stage['disposition'] in ('inserted','updated','committed'):
            decision.update({'already_published':True,'reason':'Already published in earlier pass','target_record_id':stage['target_record_id']})
            results.append(decision);continue
        if reviewed_rules.get(r['source_id'],{}).get('hold_reason'):
            decision['reason']=reviewed_rules[r['source_id']]['hold_reason'];results.append(decision);continue
        candidates=[evidence[m.key_url(u)] for u in r['urls'] if m.key_url(u) in evidence and evidence[m.key_url(u)].get('status')==200 and (not require_local or m.key_url(u) in local_success)]
        if r['kind']=='organization':
            code=country_code(r['country_label']);decision['reason']='Organization identity or country unverified'
            identity=[]
            for ev in candidates:
                meta=ev.get('meta',{});header=' '.join([meta.get('og:title','')]+ev.get('text',[])[:8])
                if len(m.name_key(r['name']))>=4 and m.name_key(r['name']) in m.name_key(header):identity.append(ev)
            if code and identity and not r['inactive_signal']:
                matches=org_index[(m.name_key(r['name']),country_ids[code])]
                if len(matches)<=1:
                    socials={}
                    for u in r['urls']:
                        if matches_domain(u, 'instagram.com'):socials['instagram']=u
                        if matches_domain(u, 'facebook.com'):socials['facebook']=u
                    websites=[u for u in r['urls'] if not re.search(r'(instagram|facebook|twitter|x)\.com/',u)]
                    shared=False
                    if matches:
                        strings=re.findall(r'https?://[^\s\"\'<>]+',json.dumps([matches[0].get('website'),matches[0].get('social')]))
                        shared=bool({m.key_url(u) for u in strings}&{m.key_url(u) for u in r['urls']})
                    domain_conflicts=[o for u in websites for o in org_domains.get(m.urllib.parse.urlsplit(u).hostname,[]) if not matches or o['id']!=matches[0]['id']]
                    safe=(not matches or shared) and not domain_conflicts
                    decision.update({'verified':safe,'reason':'Linked organization page corroborates supplied directory identity' if safe else 'Existing organization needs identity review: shared name or domain',
                        'matched_id':matches[0]['id'] if matches else None,'name':r['name'],'country':code,'country_id':country_ids[code],
                        'website':websites[0] if websites else None,'social':socials,'evidence_url':identity[0]['url']})
                else:decision['reason']='Multiple existing organizations share name and country'
            results.append(decision);continue
        verified=None
        if r.get('lab'):
            official=lab_index.get((r['start_date'],m.name_key(r['name'])))
            if official:
                verified={'name':official['name'],'start_date':official['start'],'city':'Berlin','country':'DE',
                    'venue_id':lab_venue['id'],'venue_name':lab_venue['name'],'timezone':'Europe/Berlin',
                    'address':lab_venue['address'],'lat':lab_venue['latitude'],'lng':lab_venue['longitude'],
                    'description':official['description'],'url':official['url'],'method':'official-venue-microdata','adult':True}
        for url in r['urls']:
            if require_local and m.key_url(url) not in local_success:continue
            detail=extra.get(m.key_url(url))
            if not detail:continue
            title=detail.get('meta',{}).get('og:title','')
            parsed=re.match(r'^(.*), ([^,]+), \w{3}\s+(\d{1,2}) (\w{3}) (\d{2,4})$',title)
            if not parsed:continue
            try:day=dt.datetime.strptime(' '.join(parsed.group(i) for i in (3,4,5)),'%d %b %y').date().isoformat()
            except ValueError:continue
            code=country_code(detail.get('country_name'));city=parsed[2]
            venue_index=next((i for i,t in enumerate(detail['text']) if t.strip()=='Venue:'),None)
            venue_text=detail['text'][venue_index+1] if venue_index is not None and venue_index+1<len(detail['text']) else ''
            if not code and re.search(r'\b[A-Z]{1,2}\d[A-Z\d]?\s+\d[A-Z]{2}\b',venue_text):code='GB'
            if day!=r['start_date'] or r['end_date']!=day or m.name_key(city)!=m.name_key(r['city']) or code not in ZONES:continue
            lines=detail['text'];time=next((re.search(r', (\d{1,2}:\d{2})',t) for t in lines if re.match(r'^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) ',t)),None)
            if not time:continue
            start=dt.datetime.fromisoformat(day+'T'+time[1]).replace(tzinfo=m.ZoneInfo(ZONES[code])).isoformat()
            verified={'name':html.unescape(parsed[1]),'start_date':start,'city':r['city'],'country':code,'timezone':ZONES[code],
                'url':url,'venue_name':venue_text.split(',')[0] or None,'address':venue_text or None,'description':None,'method':'linked-bluf-event-detail'}
        for ev in candidates:
            for obj in m.flatten_jsonld(ev.get('jsonld',[])):
                typ=obj.get('@type',[]);typ=[typ] if isinstance(typ,str) else typ
                if not any(t.endswith('Event') for t in typ) or not obj.get('name') or not obj.get('startDate'):continue
                location=obj.get('location',{});location=location[0] if isinstance(location,list) and location else location
                if not isinstance(location,dict):continue
                addr=location.get('address',{})
                if not isinstance(addr,dict):continue
                city=addr.get('addressLocality','');country=addr.get('addressCountry','')
                country=country.get('name','') if isinstance(country,dict) else country
                code=country if country in country_ids else country_code(country)
                if not code or m.name_key(city)!=m.name_key(r['city']):continue
                start=obj['startDate'];end=obj.get('endDate')
                if not isinstance(start,str) or (end and not isinstance(end,str)):continue
                if start[:10]!=r['start_date'] or (end and end[:10]!=r['end_date']):continue
                if not re.search(r'(Z|[+-]\d\d:\d\d)$',start):continue
                verified={'name':html.unescape(obj['name']),'start_date':start,'end_date':end,'city':city,'country':code,
                    'venue_name':location.get('name'),'address':addr.get('streetAddress'),'description':plain(obj.get('description','')),
                    'url':ev['url'],'method':'linked-event-jsonld'}
        # Explicit organizer announcement: the caption states 2026 and a third-Saturday recurrence.
        if any(m.key_url(u)==m.key_url('https://www.instagram.com/p/DSk9mHSjXol/') for u in r['urls']):
            ev=next((x for x in candidates if '/DSk9mHSjXol' in x['url']),None)
            cap=m.source_caption(ev) if ev else ''
            day=dt.date.fromisoformat(r['start_date'])
            if ('LEATHER CRUISE - 2026' in cap and 'third Saturday each month from 19:00 at The Underground Club' in cap
                and day.year==2026 and day.weekday()==5 and 15<=day.day<=21 and r['city']=='London'):
                venue=next(v for v in load('venues-snapshot.json') if v['name']=='The Underground' and v['city']=='London' and v['country']=='GB')
                verified={'name':'Leather Cruise','start_date':dt.datetime.combine(day,dt.time(19)).replace(tzinfo=m.ZoneInfo('Europe/London')).isoformat(),
                    'city':'London','country':'GB','venue_id':venue['id'],'venue_name':venue['name'],'timezone':'Europe/London',
                    'url':ev['url'],'description':cap,'method':'explicit-organizer-yearly-recurrence'}
        rule=reviewed_rules.get(r['source_id'])
        if rule:
            ev=next((x for x in candidates if m.key_url(x['url'])==m.key_url(rule['url'])),None)
            cap=m.source_caption(ev) if ev else ''
            auxiliary=evidence.get(m.key_url(rule.get('auxiliary_url',rule['url'])),{})
            auxiliary_text=' | '.join(auxiliary.get('text',[]))
            auxiliary_ok=all(term in auxiliary_text for term in rule.get('auxiliary_terms',[]))
            if require_local and rule.get('auxiliary_url'):auxiliary_ok=auxiliary_ok and m.key_url(rule['auxiliary_url']) in local_success
            if (auxiliary_ok and all(term in cap for term in rule['proof_terms']) and r['start_date'] in m.explicit_dates(cap)
                and r['start_date']==r['end_date']):
                if rule['time']:
                    zone=ZONES.get(rule['country'],'Europe/Vienna' if rule['country']=='AT' else None)
                    verified={'name':rule['name'],'start_date':dt.datetime.fromisoformat(r['start_date']+'T'+rule['time']).replace(tzinfo=m.ZoneInfo(zone)).isoformat(),
                        'city':r['city'],'country':rule['country'],'timezone':zone,'venue_name':rule['venue_name'],
                        'url':rule.get('canonical_url',rule['url']),'description':cap,'method':'reviewed-organizer-caption','adult':rule['name']=='The SUBJECT',
                        **{k:rule[k] for k in ('address','postal_code','age_restriction','event_type') if rule.get(k)}}
                else:
                    decision['confirmed_title']=rule['name'];decision['reason']='Title and date confirmed; start time unannounced'
        flyer_rule=flyer_rules.get(r['source_id'])
        if flyer_rule:
            ev=next((x for x in candidates if m.key_url(x['url'])==m.key_url(flyer_rule['url'])),None)
            cap=m.source_caption(ev) if ev else ''
            flyer=flyer_evidence.get(m.key_url(flyer_rule['url']),{})
            official_time=evidence.get(m.key_url(flyer_rule.get('official_time_url',flyer_rule['url'])),{})
            official_time_text=' | '.join(official_time.get('text',[]))
            official_time_ok=all(term in official_time_text for term in flyer_rule.get('official_time_terms',[]))
            if (official_time_ok and all(term in cap for term in flyer_rule['proof_terms']) and r['start_date'] in m.explicit_dates(flyer.get('text',''))
                and r['start_date']==r['end_date']):
                if flyer_rule['time']:
                    zone=ZONES[flyer_rule['country']]
                    verified={'name':flyer_rule['name'],'start_date':dt.datetime.fromisoformat(r['start_date']+'T'+flyer_rule['time']).replace(tzinfo=m.ZoneInfo(zone)).isoformat(),
                        'city':r['city'],'country':flyer_rule['country'],'timezone':zone,'venue_name':flyer_rule['venue_name'],
                        'url':flyer_rule.get('canonical_url',flyer_rule['url']),'method':'reviewed-flyer-and-organizer-caption'}
                else:
                    decision['confirmed_title']=flyer_rule['name'];decision['reason']='Flyer and caption confirm title/date; start time unannounced'
        for ev in candidates:
            cap=m.source_caption(ev)
            if not cap or r['start_date'] not in m.explicit_dates(cap) or r['start_date']!=r['end_date']:continue
            if verified is None and 'FetischTreff' in cap and ('@luckysffm' in cap or 'Switchboard' in cap) and r['city']=='Frankfurt':
                clock=re.search(r'\bAb\s*(\d{1,2})\s*Uhr',cap,re.I)
                if clock:
                    title='U35 FetischTreff Young Kinksters Hessen' if 'U35 FetischTreff' in cap else 'FetischTreff'
                    verified={'name':title,'start_date':dt.datetime.fromisoformat(r['start_date']+f'T{int(clock[1]):02}:00').replace(tzinfo=m.ZoneInfo('Europe/Berlin')).isoformat(),
                        'city':'Frankfurt','country':'DE','timezone':'Europe/Berlin','venue_name':'Switchboard' if 'Switchboard' in cap else "Lucky's",
                        'url':ev['url'],'description':cap,'method':'explicit-flc-organizer-caption'}
        proposals=[]
        for ev in candidates:
            cap=m.source_caption(ev)
            title=m.title_proposal(cap)
            if title:proposals.append({'title':title,'url':ev['url'],'date_mentions':sorted(m.explicit_dates(cap)),
                                      'caption':cap[:5000],'city_mentioned':m.name_key(r['city']) in m.name_key(cap)})
        if proposals:decision['title_proposals']=proposals
        if verified:
            proof_urls=[verified['url']]
            if rule and rule.get('auxiliary_url'):proof_urls.append(rule['auxiliary_url'])
            verified['evidence_sources']=[{'url':u,'retrieved_at':evidence.get(m.key_url(u),{}).get('retrieved_at'),
                'sha256':evidence.get(m.key_url(u),{}).get('sha256'),'engine':'local-firecrawl' if evidence.get(m.key_url(u),{}).get('local_firecrawl') else 'retained-source',
                'local_attempt_at':local_evidence.get(m.key_url(u),{}).get('retrieved_at'),
                'local_content_available':m.key_url(u) in local_success} for u in proof_urls]
            check=dict(r,**{k:verified[k] for k in ('name','city','country')});check['venue_id']=verified.get('venue_id');check['venue_name']=verified.get('venue_name')
            candidates_existing=event_index[(m.name_key(check['name']),m.name_key(check['city']),r['start_date'])]
            matches=m.match_existing(check,candidates_existing)
            nearby=city_day_index[(m.name_key(check['city']),r['start_date'])]
            near=[e for e in nearby if e not in matches and not separate_occurrences(e,verified) and ((check.get('venue_id') and check['venue_id']==e.get('venue_id')) or (check.get('venue_name') and e.get('venue_name') and m.name_key(check['venue_name'])==m.name_key(e['venue_name'])) or (min(len(m.name_key(check['name'])),len(m.name_key(e['title'])))>=8 and (m.name_key(check['name']) in m.name_key(e['title']) or m.name_key(e['title']) in m.name_key(check['name']))) or SequenceMatcher(None,m.name_key(check['name']),m.name_key(e['title'])).ratio()>=0.82)]
            if len(matches)<=1 and not near:
                decision.update({'verified':True,'reason':verified['method'],'normalized':verified,'matched_id':matches[0]['id'] if matches else None})
            else:decision['reason']='Existing occurrence conflict or multiple identity matches; manual merge required'
        else:
            matches=m.match_existing(r,event_index[(m.name_key(r.get('name')),m.name_key(r['city']),r['start_date'])]) if r.get('name') else []
            if len(matches)==1:
                existing=matches[0];decision['existing_candidate_id']=existing['id'];decision['reason']='Existing identity match; current linked source does not verify occurrence'
                primary=prior_lab.get(existing['id']);donor=primary.get('payload',{}).get('normalized',{}) if primary else {}
                donor_start=donor.get('start_date') or donor.get('dates',{}).get('start')
                if (r.get('lab') and donor_start and m.local_day(donor_start,'Europe/Berlin')==r['start_date']
                    and m.name_key(donor.get('name',donor.get('title')))==m.name_key(r['name'])):
                    decision.update({'verified':True,'reason':'existing-official-venue-source-provenance','matched_id':existing['id'],
                        'normalized':{'name':existing['title'],'start_date':donor_start,'city':'Berlin','country':'DE',
                            'venue_id':lab_venue['id'],'venue_name':lab_venue['name'],'timezone':'Europe/Berlin',
                            'url':primary['source_url'],'method':'existing-official-venue-source-provenance','adult':True}})
        results.append(decision)
    shared_org_urls=defaultdict(list)
    for item in results:
        if item['verified'] and item['kind']=='organization':shared_org_urls[(item['country'],m.key_url(item['evidence_url']))].append(item)
    for group in shared_org_urls.values():
        if len(group)>1:
            for item in group:item['verified']=False;item['reason']='Multiple directory organizations share primary identity URL'
    (OUT/'verification-plan.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    summary={'records':len(results),'verified':sum(r['verified'] for r in results),'verified_by_kind':dict(Counter(r['kind'] for r in results if r['verified'])),
        'verified_existing_matches':sum(r['verified'] and bool(r.get('matched_id')) for r in results),
        'title_proposals':sum(bool(r.get('title_proposals')) for r in results),'confirmed_titles_held':sum(bool(r.get('confirmed_title')) for r in results),'existing_unverified_candidates':sum(bool(r.get('existing_candidate_id')) for r in results),
        'already_published':sum(bool(r.get('already_published')) for r in results),
        'held_reasons':dict(Counter(r['reason'] for r in results if not r['verified'] and not r.get('already_published')))}
    (OUT/'verification-plan-summary.json').write_text(json.dumps(summary,indent=2));print(json.dumps(summary,indent=2))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--local-only',action='store_true');args=parser.parse_args();plan(require_local=args.local_only)
