import { assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { festivalUrl, programmeLinks, programmeEvents, programmeReject, programmeSourceId, evidenceDate, evidenceEvents, futureEdition, programmeRoot, enqueueProgrammeLinks, type FestivalScan } from './parse.ts'

const scan: FestivalScan = {
  festival_id:'f',edition_id:'e',name:'Example Pride',edition_title:'Example Pride 2027',
  website:'https://festival.example',programme_url:null,start_date:'2027-01-17T00:00:00Z',
  end_date:'2027-01-20T23:59:00Z',city:'Melbourne',country:'AU',timezone:'Australia/Melbourne',
  pending_urls:[],visited_urls:[],lease_token:'lease',
}
const page = (events: unknown[]) => `<script type="application/ld+json">${JSON.stringify(events)}</script>`
const event = { '@type':'Event', name:'Opening party', startDate:'2027-01-17T18:00:00+11:00',endDate:'2027-01-17T22:00:00+11:00', url:'https://festival.example/events/opening' }

Deno.test('date-only editions retain the final local night across UTC and DST boundaries',()=>{
  const item=programmeEvents(page([event]),scan.website).events[0]
  for(const [timezone,day,start,end] of [
    ['America/Denver','2027-01-24','2027-01-24T22:00:00-07:00','2027-01-25T04:00:00-07:00'],
    ['Pacific/Honolulu','2027-01-24','2027-01-24T22:00:00-10:00','2027-01-25T04:00:00-10:00'],
    ['Pacific/Auckland','2027-01-24','2027-01-24T22:00:00+13:00','2027-01-25T04:00:00+13:00'],
    ['America/New_York','2027-03-14','2027-03-14T22:00:00-04:00','2027-03-15T04:00:00-04:00'],
    ['America/New_York','2027-11-07','2027-11-07T22:00:00-05:00','2027-11-08T04:00:00-05:00'],
  ]) {
    const edition={...scan,timezone,start_date:`${day}T00:00:00Z`,end_date:`${day}T00:00:00Z`}
    assertEquals(programmeReject({...item,start,end},edition),null,timezone)
    assertEquals(programmeReject({...item,start,end:new Date(Date.parse(end)+3*3600000).toISOString()},edition),'outside_edition',timezone)
  }
})

Deno.test('an explicit edition end does not receive another full calendar day',()=>{
  const item=programmeEvents(page([event]),scan.website).events[0]
  const edition={...scan,timezone:'America/Denver',start_date:'2027-01-17T17:00:00Z',end_date:'2027-01-25T01:00:00Z'}
  assertEquals(programmeReject({...item,start:'2027-01-25T00:00:00Z',end:'2027-01-25T07:00:00Z'},edition),null)
  assertEquals(programmeReject({...item,start:'2027-01-25T08:00:00Z',end:null},edition),'outside_edition')
})

Deno.test('discovers published programme links and rejects external, private and archived links', () => {
  const html='<a href="/programme">Programme</a><a href="/events/opening">Party</a><a href="https://evil.example/events">Events</a><a href="/archive/programme">Old</a><a href="/calendar.ics">Calendar</a>'
  assertEquals(programmeLinks(html,scan.website,scan.website), ['https://festival.example/programme','https://festival.example/calendar.ics','https://festival.example/events/opening'])
  for (const url of ['http://127.0.0.1','http://169.254.169.254','https://name:secret@festival.example','https://gayout.com','https://www.misterbandb.com/gay-events/italy/florence/gay-pride','https://travelgay.com','file:///etc/passwd']) assertThrows(()=>festivalUrl(url))
})
Deno.test('reads nested structured programme events without inventing dates',()=>{
  const parsed=programmeEvents(page([{'@graph':[event,{'@type':'Event',name:'Undated'}]}]),scan.website)
  assertEquals(parsed.events.length,1)
  assertEquals(programmeReject(parsed.events[0],scan),null)
  assertEquals(programmeReject({...parsed.events[0],start:'2026-01-17'},scan),'outside_edition')
  assertEquals(programmeReject({...parsed.events[0],start:'2027-01-17T18:00:00'},scan),'invalid_date_or_timezone')
  assertEquals(programmeReject({...parsed.events[0],title:'Example Pride 2027'},scan),'umbrella')
})
Deno.test('reads an ICS programme, reports unsupported recurrence and gives simultaneous events distinct IDs',()=>{
  const ics='BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:a\nSUMMARY:Workshop\nDTSTART:20270118T110000Z\nDTEND:20270118T120000Z\nEND:VEVENT\nEND:VCALENDAR'
  const [e]=programmeEvents(ics,scan.website+'/programme.ics').events
  assertEquals(e.title,'Workshop')
  assertEquals(programmeReject(e,scan),null)
  assertEquals(programmeSourceId(e,scan)===programmeSourceId({...e,title:'Another workshop'},scan),false)
})
Deno.test('calendar display and export variants retain canonical event URL and occurrence identity',()=>{
  const body='BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:opening\nSUMMARY:Workshop\nDTSTART:20270118T110000Z\nLOCATION:Town Hall\nURL:https://festival.example/events/workshop/?a=1&b=2\nEND:VEVENT\nEND:VCALENDAR'
  const urls=['/calendar/list/?ical=1','/calendar/photo/?outlook-ical=1','/calendar/map/page/2/?ical=1']
  const events=urls.map(path=>programmeEvents(body,scan.website+path).events[0])
  assertEquals(events.map(e=>e.url),Array(3).fill('https://festival.example/events/workshop/?a=1&b=2'))
  assertEquals(new Set(events.map(e=>programmeSourceId(e,scan))).size,1)
  assertEquals(events.map(e=>programmeReject(e,scan)),[null,null,null])
  assertEquals(programmeEvents(body.replace(/\nURL:[^\n]+/,''),scan.website+'/calendar.ics').events[0].url,scan.website+'/calendar.ics')
  for(const url of ['https://other.example/event','https://127.0.0.1/event','https://user:secret@festival.example/event','javascript:alert(1)','http://festival.example/event']) {
    const e=programmeEvents(body.replace('https://festival.example/events/workshop/?a=1&b=2',url),scan.website+'/calendar.ics').events[0]
    assertEquals(e.url,scan.website+'/calendar.ics')
    assertEquals(programmeReject(e,scan),null)
  }
})
Deno.test('prose extraction accepts only literal title and complete source date evidence',()=>{
  const text="Midsumma Carnival Melbourne's biggest queer day out. Sunday 17 January 2027 | 11am–9pm | Alexandra Gardens | FREE"
  const rows=[{title:'Midsumma Carnival',date_text:'Sunday 17 January 2027',venue:'Alexandra Gardens'},
    {title:'Invented party',date_text:'Sunday 17 January 2027'},
    {title:'Midsumma Carnival',date_text:'18 January 2027'}]
  const events=evidenceEvents(rows,text,scan.website+'/events/carnival')
  assertEquals(events.length,1)
  assertEquals(events[0].start,'2027-01-17')
  assertEquals(events[0].venueName,'Alexandra Gardens')
  assertEquals(evidenceDate('17 January'),null)
  assertEquals(evidenceDate('31 February 2027'),null)
  assertEquals(evidenceDate('January 17, 2027'),'2027-01-17')
  assertEquals(evidenceDate('2027-01-17'),'2027-01-17')
})
Deno.test('does not treat date ranges as single-day events',()=>{
  assertEquals(evidenceDate('17–20 January 2027'),null)
})

Deno.test('keeps simultaneous programme items distinct and refuses cancellations',()=>{
  const parsed=programmeEvents(page([event,{...event,name:'Parallel workshop'},{...event,name:'Cancelled party',eventStatus:'https://schema.org/EventCancelled'}]),scan.website)
  assertEquals(parsed.events.length,3)
  assertEquals(programmeReject(parsed.events.find((e)=>e.title==='Cancelled party')!,scan),'cancelled')
})
Deno.test('fenced model output preserves literal programme evidence', async () => {
  const { extractJsonCandidates, parseJsonObject } = await import('../_shared/json-extract.ts')
  const response = '```json\n{"events":[{"title":"Carnival","date_text":"17 January 2027"}]}\n```'
  const extracted = extractJsonCandidates(response).map(parseJsonObject).find(Boolean)
  const events = evidenceEvents(extracted?.events, 'Carnival takes place 17 January 2027.', scan.website)
  assertEquals(events.map((event) => [event.title, event.start]), [['Carnival', '2027-01-17']])
})

Deno.test('German programme prose preserves literal local screening times',()=>{
 const text='Skiff am 5. November 2026 um 20:30 Uhr im Cinema.'
 const found=evidenceEvents([{title:'Skiff',date_text:'5. November 2026 um 20:30 Uhr',venue:'Cinema'}],text,scan.website,'Europe/Berlin')
 assertEquals(found[0].start,'2026-11-05T19:30:00.000Z')
 assertEquals(evidenceDate('31.11.2026'),null)
})
Deno.test('native programme identity survives a published time correction',()=>{
 const original={...programmeEvents(page([event]),scan.website).events[0],sourceKey:'official-occurrence-1'}
 assertEquals(programmeSourceId(original,scan),programmeSourceId({...original,start:'2027-01-17T19:00:00+11:00'},scan))
})

Deno.test('future official editions roll over without converting unrelated future films into festivals',()=>{
 const announcement={...programmeEvents(page([event]),scan.website).events[0],title:'Example Pride 2028',start:'2028-01-17T18:00:00+11:00',end:'2028-01-20T22:00:00+11:00'}
 assertEquals(futureEdition(announcement,scan,Date.parse('2027-01-01')),true)
 assertEquals(futureEdition({...announcement,title:'Unrelated film'},scan,Date.parse('2027-01-01')),false)
 assertEquals(futureEdition({...announcement,status:'https://schema.org/EventCancelled'},scan,Date.parse('2027-01-01')),false)
})

Deno.test('only explicitly enrolled cross-site organiser pages expand crawl scope',()=>{
 const enrolled={...scan,monitor_urls:['https://venue.example/event?id=123']}
 assertEquals(programmeRoot('https://venue.example/event?id=123',enrolled),'https://venue.example/event?id=123')
 assertThrows(()=>programmeRoot('https://venue.example/event?id=124',enrolled))
 assertThrows(()=>programmeRoot('http://127.0.0.1/event',enrolled))
})

Deno.test('published listing pagination precedes film details and faceted filters',()=>{
 const html='<a href="/film/one">Film</a><a href="/programme?day=Friday">Programme</a><a href="/programme?416aca02_page=2">2</a><a href="/programme.pdf">Programme booklet</a>'
 assertEquals(programmeLinks(html,scan.website,scan.website),[scan.website+'/programme?416aca02_page=2',scan.website+'/programme.pdf',scan.website+'/film/one',scan.website+'/programme?day=Friday'])
})

Deno.test('pre-event date allowance does not turn a whole-festival umbrella into a screening',()=>{
 const umbrella={...programmeEvents(page([event]),scan.website).events[0],title:'Festival week celebrations',start:scan.start_date,end:scan.end_date}
 assertEquals(programmeReject(umbrella,scan),'umbrella_span')
})

Deno.test('Queersicht full CMS pages continue through the reviewed hidden pagination endpoint',()=>{
 const row='<a class="spieltag w-inline-block" href="/de/film/test">Film</a>'
 const url='https://www.queersicht.ch/de/programm-offiziell'
 assertEquals(programmeLinks(row.repeat(100),url,url)[0],url+'?416aca02_page=2')
 assertEquals(programmeLinks(row,url+'?416aca02_page=2',url).some(u=>u.includes('_page=3')),false)
})

Deno.test('pagination jumps ahead of homepage details already in the crawl queue',()=>{
 const queue=[scan.website+'/film/one',scan.website+'/film/two']
 enqueueProgrammeLinks(queue,[scan.website+'/programme?416aca02_page=2'],new Set())
 assertEquals(queue[0],scan.website+'/programme?416aca02_page=2')
})

Deno.test('The festival header on its homepage is not a programme item, a screening is',()=>{
  const pink:FestivalScan={...scan,name:'PinkPanorama Filmfestival',edition_title:'PinkPanorama Filmfestival 2026',city:'Luzern',country:'CH',timezone:'Europe/Zurich',
    website:'https://www.pinkpanorama.ch/',start_date:'2026-11-18',end_date:'2026-11-21'}
  const header={title:'PinkPanorama',start:'2026-11-21',end:null,description:'vom 18. – 21. November 2026',url:'https://www.pinkpanorama.ch/',image:null,venueName:null,
    street:null,city:null,country:null,region:null,postal:null,lat:null,lng:null,online:false}
  for(const title of ['PinkPanorama','PinkPanorama 2026','PinkPanorama Film Festival','PinkPanorama Luzern'])assertEquals(programmeReject({...header,title},pink),'umbrella',title)
  assertEquals(programmeReject({...header,url:'https://pinkpanorama.ch/?__qg_chunk=1'},pink),'umbrella')
  // The title as it was imported in December 2026.
  const line='PinkPanorama vom 18. – 21. November 25 Years of Queer Cinema PinkPanorama Filmfestival Luzern'
  assertEquals(programmeReject({...header,title:line},pink),'umbrella')
  assertEquals(evidenceEvents([{title:line,date_text:'18. – 21. November 2026'}],`${line} 18. – 21. November 2026`,pink.website,pink.timezone),[])
  // Real items of the same edition.
  for(const title of ['PinkPanorama-Party','Katzenball','PinkPanorama: Apolo','Kurzfilmprogramm 2'])assertEquals(programmeReject({...header,title},pink),null,title)
  // A film with the festival's name has a time or its own page.
  const pride={...pink,name:'Pride Film Festival',edition_title:'Pride Film Festival 2026'}
  assertEquals(programmeReject({...header,title:'Pride',start:'2026-11-20T20:00:00+01:00'},pride),null)
  assertEquals(programmeReject({...header,title:'Pride',url:'https://www.pinkpanorama.ch/project/pride/'},pride),null)
})

Deno.test('A German date range is not the date of one event',()=>{
  for(const text of ['18. – 21. November 2026','vom 18. – 21. November 2026','18. bis 21. November 2026','18. bis zum 21. November 2026'])assertEquals(evidenceDate(text),null,text)
  for(const text of ['21. November 2026','Samstag, 21. November 2026, 20.15 bis 22.00 Uhr'])assertEquals(evidenceDate(text),'2026-11-21',text)
})
