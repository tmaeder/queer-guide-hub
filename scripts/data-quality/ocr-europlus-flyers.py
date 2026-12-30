#!/usr/bin/env python3
"""Read linked public event flyer images locally; OCR remains unverified evidence."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import subprocess
import urllib.request

OUT=Path('/Users/tobiasmaeder/queer-guide-hub/outputs/europlus-calendar-20261216')
CACHE=OUT/'flyer-ocr';CACHE.mkdir(exist_ok=True)
rows=json.loads((OUT/'linked-evidence.json').read_text())
rows=[r for r in rows if 'instagram.com/p/' in r['url'] and r.get('meta',{}).get('og:image')]

def ocr(row):
    key=hashlib.sha256(row['url'].encode()).hexdigest();path=CACHE/(key+'.json')
    if path.exists():return json.loads(path.read_text())
    result={'url':row['url'],'image_url':row['meta']['og:image']}
    image=CACHE/(key+'.jpg')
    try:
        request=urllib.request.Request(result['image_url'],headers={'User-Agent':'Mozilla/5.0'})
        with urllib.request.urlopen(request,timeout=25) as response:
            data=response.read(6_000_001)
            if len(data)>6_000_000:raise ValueError('Image exceeds byte limit')
            image.write_bytes(data);result['image_sha256']=hashlib.sha256(data).hexdigest()
        process=subprocess.run(['tesseract',str(image),'stdout','--psm','11','-l','eng'],capture_output=True,text=True,timeout=35,
            env={**os.environ,'OMP_THREAD_LIMIT':'1'})
        if process.returncode:raise ValueError(process.stderr[:300])
        result['text']=process.stdout
    except Exception as error:result['error']=str(error)
    path.write_text(json.dumps(result,ensure_ascii=False));return result

results=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    for result in pool.map(ocr,rows):
        results.append(result)
        if len(results)%100==0:print('OCR checked',len(results),'/',len(rows),flush=True)
(OUT/'flyer-ocr.json').write_text(json.dumps(results,ensure_ascii=False))
print(json.dumps({'images':len(results),'readable':sum(bool(r.get('text','').strip()) for r in results),'errors':sum('error' in r for r in results)}),flush=True)
