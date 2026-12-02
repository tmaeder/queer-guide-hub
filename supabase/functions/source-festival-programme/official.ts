import * as cheerio from 'npm:cheerio@1.0.0'
import JSON5 from 'npm:json5@2.2.3'
import type { JsonLdEvent } from '../_shared/jsonld-event.ts'
import type { FestivalScan } from './parse.ts'

/** Convert an explicit publisher clock in its registered local zone, including DST. */
export function localDateTime(date: string, clock: string, zone: string): string {
  const target = Date.parse(`${date}T${clock}:00Z`)
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23' })
  let instant = target
  for (let i=0;i<3;i++) {
    const displayed = Date.parse(fmt.format(new Date(instant)).replace(' ','T')+'Z')
    instant += target-displayed
  }
  if (fmt.format(new Date(instant)).replace(' ','T') !== `${date}T${clock}:00`) throw Error('Invalid local programme clock')
  return new Date(instant).toISOString()
}

/** Reviewed organiser formats. No JavaScript from a publisher is executed. */
export function officialEvents(html: string, url: string, scan: FestivalScan): JsonLdEvent[] {
  const $=cheerio.load(html), host=new URL(url).hostname.replace(/^www\./,''), events: JsonLdEvent[]=[]
  const year=/\b(20\d{2})\b/.exec(new URL(url).pathname)?.[1]
  const add=(title:string,date:string,clock:string,venue:string|null,link=url,description:string|null=null)=>{
    if (!title.trim() || !/^20\d{2}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(clock) || !scan.timezone) return
    events.push({title:title.trim(),start:localDateTime(date,clock,scan.timezone),end:null,venueName:venue,url:new URL(link,url).href,description,image:null,street:null,city:null,region:null,country:null,postal:null,lat:null,lng:null,online:false})
  }
  if(host==='xposedfilmfestival.com' && year) $('.fest-row').each((_,el)=>{
    const x=$(el),day=/(\d+) May/.exec(x.find('.fest-date').text()),time=/(\d{1,2}:\d{2})\s*\/\s*(.+)/.exec(x.find('.fest-venue-text').text()),a=x.find('.fest-title-link')
    if(day&&time)add(a.text(),`${year}-05-${day[1].padStart(2,'0')}`,time[1].padStart(5,'0'),time[2],a.attr('href'))
  })
  if(host==='queerfilm.de' && year) $('.entry-content .wp-block-column').each((_,el)=>{
    const x=$(el),h=x.find('h4').first(),label=x.find('p').first().text(),date=/(\d{1,2})\.(\d{1,2})\./.exec(label)
    if(!h.length||!date)return
    for(const time of label.matchAll(/\d{1,2}:\d{2}/g))add(h.text(),`${year}-${date[2].padStart(2,'0')}-${date[1].padStart(2,'0')}`,time[0].padStart(5,'0'),label.split('Uhr').at(-1)?.replace(/^[ ,]+/,'')??null,x.find('a').last().attr('href'),x.text().trim())
  })
  if(host==='pridepictures.de') $('.program-slot-row[data-datetime]').each((_,el)=>{
    const x=$(el),timestamp=Number(x.attr('data-datetime'))*1000
    if(!Number.isFinite(timestamp))return
    const title=x.find('.program-slot-title').text().trim(),tags=x.find('.tag').map((_,e)=>$(e).text().trim()).get()
    if(title)events.push({title,start:new Date(timestamp).toISOString(),end:null,venueName:tags[1]??null,url:new URL(x.find('a').attr('href')??url,url).href,description:null,image:null,street:null,city:null,region:null,country:null,postal:null,lat:null,lng:null,online:false})
  })
  if(host==='queergestreift.com') $('article.mec-event-article').each((_,el)=>{
    const x=$(el),a=x.find('.mec-event-title a'),id=a.attr('data-event-id'),time=/\d{1,2}:\d{2}/.exec(x.find('.mec-event-time').text())
    if(!id||!time)return
    // The enclosing calendar month supplies the year; never borrow next edition's year.
    const container=x.closest('[id*="20"]'),month=/20\d{4}/.exec(container.attr('id')??'')?.[0]
    const day=x.find('.mec-date-day').text().trim()
    if(month&&day)add(a.text(),`${month.slice(0,4)}-${month.slice(4,6)}-${day.padStart(2,'0')}`,time[0].padStart(5,'0'),x.find('.mec-event-loc-place').text(),a.attr('href'))
  })
  if(host==='pinkpanorama.ch') $('script').each((_,el)=>{
    const script=$(el).html()??'',match=/const items\s*=\s*(\[[\s\S]*?\n\s*\]);/.exec(script)
    if(!match)return
    const items=JSON5.parse(match[1])
    if(!Array.isArray(items))return
    for(const item of items)if(typeof item.day==='string'&&typeof item.time==='string'&&typeof item.title==='string') {
      add(item.title.replace(' - AUSVERKAUFT',''),item.day,item.time,item.venue??null,item.url??url,item.desc??null)
      const event=events.at(-1) as (JsonLdEvent & {programmeType?:string;sourceKey?:string})|undefined
      if(event){event.programmeType=item.type==='film'?'film':'other';event.sourceKey=new URL(item.url??url,url).href+'|'+item.title}
    }
  })
  if(host==='queerstreifen.de' && year) $('h2.elementor-heading-title').each((_,el)=>{
    const h=$(el),block=h.parents('.elementor-column').first(),m=/(\d{1,2})\. November (20\d{2})\s*[•·]\s*(?:ab )?(\d{1,2})[:.](\d{2})/.exec(block.text().replace(/\s+/g,' '))
    if(m&&m[2]===year)add(h.text(),`${m[2]}-11-${m[1].padStart(2,'0')}`,`${m[3].padStart(2,'0')}:${m[4]}`,'Cinema Münster')
  })
  if(host==='koki-es.de' && /QueerFilmFestival/.test($.text())) {
    const title=$('h1').first().text()
    for(const m of $.text().matchAll(/(\d{2})\.(\d{2})\.(20\d{2})\s*\|\s*(\d{1,2})[.](\d{2}) Uhr/g))add(title,`${m[3]}-${m[2]}-${m[1]}`,`${m[4].padStart(2,'0')}:${m[5]}`,'Kommunales Kino Esslingen')
  }
  if(host==='queerfilmfest-rostock.de') $('.qff-programmliste time[datetime]').each((_,el)=>{
    const x=$(el).parent(),m=/^(20\d{2}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec($(el).attr('datetime')??'')
    if(!m)return
    const own=x.children('h2,h3').first(),title=own.length?own.text():x.find('.qff-block-title,h2,h3').first().text()
    add(title,m[1],m[2],$(el).text().replace(/\d{2}:\d{2} Uhr/,'').trim())
  })
  if(host==='perlenfilmfestival.de' && year) $('strong,b').each((_,el)=>{
    const x=$(el),m=/(\d{1,2})\. Oktober (20\d{2}), (\d{1,2}:\d{2}) Uhr/.exec(x.text())
    if(!m||m[2]!==year)return
    const h=x.closest('.dmNewParagraph').prevAll().find('h1,h2,h3').last()
    if(h.length)add(h.text(),`${m[2]}-10-${m[1].padStart(2,'0')}`,m[3].padStart(5,'0'),'Kommunales Kino Hannover')
  })
  if(host==='everybodysperfect.ch') $('.tkt_program_event').each((_,el)=>{
    const x=$(el),title=x.find('h6').text().trim(),raw=x.attr('data-date'),a=x.find('a').first()
    let dates:string[]=[]
    try { const value=JSON.parse(raw??'null');dates=typeof value==='string'?value.split(','):[] } catch {return}
    const times=x.find('small.date').map((_,e)=>/\d{2}:\d{2}/.exec($(e).text())?.[0]??'').get()
    if(dates.length!==times.length)return
    dates.forEach((date,i)=>add(title,date,times[i],null,a.attr('href')))
  })
  if(host==='xposedfilmfestival.com') {
    const title=($('title').text().split(' - XPOSED')[0]??'').trim()
    for(const el of $('p').toArray()) {
      const p=$(el),m=/^(\d{2})\.(\d{2})\.(20\d{2})\s*[–-]\s*(\d{2}:\d{2})$/.exec(p.text().trim())
      if(!m)continue
      const preceding=p.closest('.elementor-widget').prevAll().find('h1,h2,h3,h4,p').last().text().trim()
      add(title,`${m[3]}-${m[2]}-${m[1]}`,m[4],preceding||null)
    }
  }
  if(host==='csdmagdeburg.de' && /Harzer/i.test(scan.name)) {
    const label=$('meta[property="og:title"]').attr('content')??'',date=$('meta[property="og:description"]').attr('content')??''
    const m=/^(\d{2})\.(\d{2})\.(20\d{2}) @ (\d{2}:\d{2})$/.exec(date)
    if(m) {
      const title=new URL(url).searchParams.get('id')==='30969' ? 'Eröffnung und Kurzfilme' : /„([^“]+)“/.exec(label)?.[1]??label
      add(title,`${m[3]}-${m[2]}-${m[1]}`,m[4],'Offener Kanal Wernigerode')
      const event=events.at(-1) as (JsonLdEvent & {programmeType?:string;sourceKey?:string})|undefined
      if(event){event.programmeType='film';event.sourceKey=new URL(url).searchParams.get('id')??url}
    }
  }
  return [...new Map(events.map(e=>[`${e.title}|${e.start}|${e.venueName}`,e])).values()]
}

/** A public Craft programme API is the authoritative source for lila's JS-only site. */
export async function apiEvents(scan: FestivalScan): Promise<JsonLdEvent[]> {
  if(new URL(scan.website).hostname.replace(/^www\./,'')!=='lilaqueerfestival.ch')return []
  const response=await fetch('https://lilaqueerfestival.ch/api/v1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:'{ entries(section:"Program", limit:null) { id title uri ...on Program_Program_Entry { programStart @formatDateTime(format:"U") programEnd @formatDateTime(format:"U") programLocation {title} } } }'}),signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw Error(`Programme API HTTP ${response.status}`)
  const data=await response.json()
  if(data.errors||!Array.isArray(data.data?.entries))throw Error('Programme API did not return its catalogue')
  return data.data.entries.filter((e:{programStart?:string})=>Number(e.programStart)>0).map((e:{id:string;title:string;uri:string;programStart:string;programEnd?:string;programLocation?:{title:string}[]})=>({sourceKey:e.id,title:e.title,start:new Date(Number(e.programStart)*1000).toISOString(),end:Number(e.programEnd)>0?new Date(Number(e.programEnd)*1000).toISOString():null,url:new URL(e.uri,scan.website).href,venueName:e.programLocation?.[0]?.title??null,description:null,image:null,street:null,city:null,country:null,region:null,postal:null,lat:null,lng:null,online:false}))
}
