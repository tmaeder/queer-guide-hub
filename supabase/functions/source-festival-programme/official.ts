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
  if(host==='lgbtfilmfest.si') $('.danWrapp').each((_,el)=>{
    const group=$(el),date=/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{2})\b/.exec(group.find('.danDatum').first().text())
    if(!date)return
    const day=`20${date[3]}-${date[2].padStart(2,'0')}-${date[1].padStart(2,'0')}`
    group.find('a[id^="scTo"]').each((_,entry)=>{
      const card=$(entry),location=card.find('.uraLokacijaWrapp'),clock=location.find('.bold').first().text().trim(),venue=location.children().eq(1).text().trim()
      // Online availability has no published clock; never turn its HTML sentinel into a screening time.
      if(!/^\d{2}:\d{2}$/.test(clock)||venue==='ONLINE')return
      const before=events.length
      add(card.find('.fSize36').first().text(),day,clock,venue,card.attr('href'),card.children().last().text().trim())
      if(events.length===before)return
      const event=events.at(-1) as JsonLdEvent&{sourceKey?:string;programmeType?:string}
      const city=card.hasClass('trst')?'Trieste':card.hasClass('maribor')?'Maribor':card.hasClass('idrija')?'Idrija':card.hasClass('koper')?'Koper':'Ljubljana'
      event.city=city;event.country=city==='Trieste'?'IT':'SI';event.sourceKey=card.attr('id');event.programmeType=card.hasClass('spremljevalni-program')?'other':'film'
    })
  })
  if(host==='queer.film' && /wicked\s*queer/i.test(scan.name)) {
    const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
    const read=(block: ReturnType<typeof $>,title:string,link:string,detail=false)=>{
      const time=block.find(detail?'.wq-event-time':'.wq-event-info').first()
      const date=/<!--[^>]*?([A-Z][a-z]{2}) (\d{2}), (20\d{2})[^>]*-->/.exec(time.html()??'')
      const clock=/@\s*(\d{1,2}):(\d{2})\s*(am|pm)/i.exec(time.text())
      if(!title.trim()||!date||!clock||!months.includes(date[1])||Number(clock[1])<1||Number(clock[1])>12)return
      const hour=Number(clock[1])%12+(clock[3].toLowerCase()==='pm'?12:0)
      const venue=block.find(detail?'.wq-event-time':'.wq-event-info').eq(1).text().trim()
      const city=/Somerville/.test(venue)?'Somerville':/Brattle/.test(venue)?'Cambridge':/Coolidge/.test(venue)?'Brookline':'Boston'
      add(title,`${date[3]}-${String(months.indexOf(date[1])+1).padStart(2,'0')}-${date[2]}`,`${String(hour).padStart(2,'0')}:${clock[2]}`,venue,link)
      const event=events.at(-1) as (JsonLdEvent & {programmeType?:string;sourceKey?:string})|undefined
      if(event){event.city=city;event.region='Massachusetts';event.country='US';event.programmeType='film';event.sourceKey=new URL(link,url).href;event.description=detail?$('meta[name="description"]').attr('content')??null:block.find('.wq-event-description').not('.w-condition-invisible').first().text().trim();const shorts=detail?$('.short-title').map((_,el)=>$(el).text().trim()).get():[];if(shorts.length)event.description=(event.description??'')+'\nProgramme films: '+shorts.join('; ')}
    }
    $('a[href*="/wickedqueer/wq-events/"]').each((_,el)=>{
      const block=$(el),title=block.find('.wq-event-title').not('.free').first().text()
      if(title)read(block,title,new URL(block.attr('href')!,url).href)
    })
    if(new URL(url).pathname.startsWith('/wickedqueer/wq-events/'))read($('body'),$('h1.heading-5-copy-2').text(),url,true)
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
    let dates:string[]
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
  if(host==='queersicht.ch' && /programm-offiziell/.test(url)) {
    const editionYear=new Date(scan.start_date).toLocaleDateString('sv-SE',{timeZone:scan.timezone??'Europe/Zurich'}).slice(0,4)
    const sourceYears=$('a[href*="themenschwerpunkte-"]').map((_,el)=>/20\d{2}/.exec($(el).attr('href')??'')?.[0]).get()
    if(sourceYears.includes(editionYear)) $('a.spieltag').each((_,el)=>{
      const x=$(el),fields=x.find('.filmdaten .details').map((_,e)=>$(e).text().trim()).get().filter(Boolean)
      const title=x.find('h1,h2').map((_,e)=>$(e).text().trim()).get().find(Boolean)
      if(!title||fields.length<2)return
      const from=new Date(scan.start_date).toLocaleDateString('sv-SE',{timeZone:scan.timezone??'Europe/Zurich'})
      const dates=[]
      for(let day=0;day<14;day++) {
        const d=new Date(Date.parse(from+'T12:00:00Z')+day*86400000)
        if(d.getTime()>Date.parse(scan.end_date)+86400000)break
        if(new Intl.DateTimeFormat('de-DE',{weekday:'long',timeZone:'UTC'}).format(d)===fields[0])dates.push(d.toISOString().slice(0,10))
      }
      if(dates.length===1) {add(title,dates[0],fields[1].padStart(5,'0'),fields[2]??null,x.attr('href'));(events.at(-1) as JsonLdEvent&{programmeType?:string}).programmeType=x.find('.filmtitel').text().trim()?'film':'other'}
    })
  }
  if(host==='queerfilmfestival.net') {
    const cityKey=(city:string)=>{
      const key=city.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z]/g,'')
      return ({koln:'cologne',wien:'vienna',nurnberg:'nuremberg',frankfurt:'frankfurtammain',halle:'hallesaale'} as Record<string,string>)[key]??key
    }
    const editionYear=new Date(scan.start_date).toLocaleDateString('sv-SE',{timeZone:scan.timezone??'Europe/Berlin'}).slice(0,4)
    const months=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember']
    let city='',venue=''
    const title=$('title').text().split('/')[0].trim()
    $('div.row.bopen div.crewbl,div.row.bopen div.crewb').each((_,el)=>{
      const x=$(el),h=x.find('h5')
      if(h.length){city=h.text().trim();return}
      if(cityKey(city)!==cityKey(scan.city??''))return
      const first=x.find('p.cfirst'),second=x.find('p.csecond')
      if(first.length)venue=first.text().trim()
      const m=/^am (\w+),? (\d{1,2})[.,] (\w+),? um (\d{1,2}(?::\d{2})?)/.exec(second.text().trim())
      if(!m)return
      const month=months.findIndex(v=>v.toLowerCase()===m[3].toLowerCase())+1
      if(!month)return
      const date=`${editionYear}-${String(month).padStart(2,'0')}-${m[2].padStart(2,'0')}`
      if(new Intl.DateTimeFormat('de-DE',{weekday:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'))!==m[1])return
      add(title,date,(m[4].includes(':')?m[4]:m[4]+':00').padStart(5,'0'),venue)
      ;(events.at(-1) as JsonLdEvent&{programmeType?:string}).programmeType='film'
    })
  }
  if(host==='queer-streifen.de' && year) {
    let title=$('h1').first().text().trim()
    $('.cm-entry-summary').children('h2,h3,p').each((_,el)=>{
      const x=$(el),text=x.text().trim()
      if(x.is('h2,h3')){title=text.replace(/ CN$/,'');return}
      const matches=[...text.matchAll(/(\d{1,2})\.(?:10\s*\.| Oktober)\s*\|\s*(\d{1,2}:\d{2})/g)]
      if(!matches.length && x.find('strong').length && text.length<150 && !text.includes('DOWNTOWN')){title=text.replace(/ CN$/,'');return}
      matches.forEach((m,i)=>{
        const note=text.slice(m.index!,(matches[i+1]?.index??text.length))
        add(title,`${year}-10-${m[1].padStart(2,'0')}`,m[2].padStart(5,'0'),note.includes('Akademiesalon')?'Akademiesalon':'Filmgalerie im Leeren Beutel')
        ;(events.at(-1) as JsonLdEvent&{programmeType?:string}).programmeType='film'
      })
    })
  }
  if(host==='qffol.de' && year) $('a[href]').each((_,el)=>{
    const x=$(el),m=/(.+?)\s*\|\s*(?:Do|Fr|Sa|So) (\d{2})\.(\d{2}) um (\d{2}:\d{2})/.exec(x.text().trim())
    if(m){add(m[1],`${year}-${m[3]}-${m[2]}`,m[4],'Cine k in der Kulturetage',x.attr('href'));(events.at(-1) as JsonLdEvent&{programmeType?:string}).programmeType='film'}
  })
  if(host==='sourafilmfest.com' && year) {
    const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
    const venue=$('a[href*="sinematranstopia"]').first().text().trim()||null
    const dateOf=(text:string)=>{
      const m=/(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{2}:\d{2})/.exec(text)
      if(!m)return null
      const date=`${year}-${String(months.indexOf(m[2])+1).padStart(2,'0')}-${m[3].padStart(2,'0')}`
      return new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'))===m[1]?{date,time:m[4]}:null
    }
    const features=[...new Map($(`a[href*="/home/program-${year}/"]`).toArray().filter(el=>$(el).closest('.toggle').children('.toggle-title').first().text().trim()==='Feature Films'&&$(el).text().trim()).map(el=>[$(el).attr('href')!,{title:$(el).text().trim(),url:$(el).attr('href')!}])).values()]
    const times=$('.date-duration-1 p').map((_,el)=>$(el).text()).get()
    if(features.length===times.length)features.forEach((film,i)=>{const d=dateOf(times[i]);if(d){add(film.title,d.date,d.time,venue,film.url);(events.at(-1) as JsonLdEvent&{programmeType?:string}).programmeType='film'}})
    $('.toggle').each((_,el)=>{const x=$(el),title=x.find('.toggle-title').first().text().trim(),d=dateOf(x.find('.date-duration').first().text());if(d&&/^Short Film Program/.test(title)){add(title,d.date,d.time,venue);(events.at(-1) as JsonLdEvent&{programmeType?:string}).programmeType='film'}})
  }
  if(host==='coastisqueer.com' && /\/event\//.test(url)) {
    const h=$('h1').first(),paragraphs=h.parent().children('p'),fields=paragraphs.first().find('span').map((_,el)=>$(el).text().trim()).get().filter(t=>t!=='•')
    const d=/^(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December) (20\d{2})$/.exec(fields[0]??'')
    const clock=/^(\d{1,2}):(\d{2})(am|pm)$/i.exec(fields[1]??'')
    if(d&&clock) {
      const months=['January','February','March','April','May','June','July','August','September','October','November','December']
      const date=`${d[3]}-${String(months.indexOf(d[2])+1).padStart(2,'0')}-${d[1].padStart(2,'0')}`
      const time=`${String(Number(clock[1])%12+(clock[3].toLowerCase()==='pm'?12:0)).padStart(2,'0')}:${clock[2]}`
      add(h.text(),date,time,paragraphs.eq(1).find('span').first().text().trim()||null)
      const event=events.at(-1)
      const hours=/(\d+)\s*hour/.exec(fields[2]??''),minutes=/(\d+)\s*min/.exec(fields[2]??'')
      const duration=Number(hours?.[1]??0)*60+Number(minutes?.[1]??0)
      if(event)(event as JsonLdEvent&{sourceKey?:string}).sourceKey=url
      if(event&&duration)event.end=new Date(Date.parse(event.start)+duration*60000).toISOString()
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
