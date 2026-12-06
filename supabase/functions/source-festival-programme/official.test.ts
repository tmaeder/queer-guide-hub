import {assertEquals,assertThrows} from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {officialEvents,localDateTime} from './official.ts'
import {programmeReject,programmeLinks,type FestivalScan} from './parse.ts'
const scan={festival_id:'f',edition_id:'e',name:'Queer Festival',edition_title:'Festival 2026',website:'https://pridepictures.de',programme_url:null,start_date:'2026-10-17T00:00:00+02:00',end_date:'2026-10-25T00:00:00+02:00',timezone:'Europe/Berlin',city:'Karlsruhe',country:'DE',pending_urls:[],visited_urls:[],lease_token:'lease'} satisfies FestivalScan
Deno.test('Ljubljana programme preserves occurrence IDs, cross-border venues and explicit clocks only',()=>{
 const card=(id:number,city:string,time:string,venue:string)=>`<a id="scTo${id}" class="film ${city}" href="/en/program/${id}/film"><div class="uraLokacijaWrapp"><div class="bold">${time}</div><div>${venue}</div></div><div><div class="fSize36">Same film</div></div></a>`
 const html='<div class="danWrapp"><div class="danDatum">Monday, 7. 12. 26</div>'+card(1,'ljubljana','20:00','Kinodvor')+card(2,'trst','21:00','Cinema Ariston')+card(3,'ljubljana','1 week','ONLINE')+'</div>'
 const events=officialEvents(html,'https://www.lgbtfilmfest.si/en/program',{...scan,timezone:'Europe/Ljubljana'})
 assertEquals(events.length,2);assertEquals(events[0].start,'2026-12-07T19:00:00.000Z')
 assertEquals(events[1].city,'Trieste');assertEquals(events[1].country,'IT')
 assertEquals((events[1] as typeof events[1]&{sourceKey:string}).sourceKey,'scTo2')
 assertEquals(officialEvents(html.replace('7. 12. 26','Date pending'),'https://www.lgbtfilmfest.si/en/program',scan),[])
})
Deno.test('explicit local screening clocks preserve DST and reject nonexistent times',()=>{
 assertEquals(localDateTime('2026-10-24','19:00','Europe/Berlin'),'2026-10-24T17:00:00.000Z')
 assertEquals(localDateTime('2026-10-25','19:00','Europe/Berlin'),'2026-10-25T18:00:00.000Z')
 assertThrows(()=>localDateTime('2026-03-29','02:30','Europe/Berlin'))
})
Deno.test('reads repeated screenings as distinct occurrences and keeps official venue',()=>{
 const row=(epoch:number)=>`<div class="program-slot-row" data-datetime="${epoch}"><a href="/events/programm-2026/film"><h4 class="program-slot-title">Film</h4></a><div class="tag">18:00</div><div class="tag">Kinemathek</div></div>`
 const found=officialEvents(row(1792342800)+row(1792429200),scan.website+'/programm',scan)
 assertEquals(found.length,2);assertEquals(found[0].venueName,'Kinemathek')
 assertEquals(found[0].title,'Film');assertEquals(found[0].start===found[1].start,false)
 assertEquals(programmeReject({...found[0],start:'2025-10-18T18:00:00+02:00'},scan),'outside_edition')
})
Deno.test('PDF booklets are crawl targets; images and external arbitrary hosts remain excluded',()=>{
 assertEquals(programmeLinks('<a href="/programme-2026.pdf">Booklet</a><a href="https://other.example/film">Film</a><a href="/film.png">Film</a>',scan.website,scan.website),[scan.website+'/programme-2026.pdf'])
})
Deno.test('publisher inline programme data is parsed without executing scripts',()=>{
 const html='<script>globalThis.compromised = true; const items=[\n{day:"2026-11-18",time:"18:30",title:"Short films",venue:"stattkino",url:"/shorts",desc:"Six films"}\n];</script>'
 const found=officialEvents(html,'https://pinkpanorama.ch/festivalprogramm/',scan)
 assertEquals(found.length,1);assertEquals(found[0].start,'2026-11-18T17:30:00.000Z')
 assertEquals((globalThis as unknown as Record<string,unknown>).compromised,undefined)
})
Deno.test('last-day evening and official pre-events are allowed without treating stale years as current',()=>{
 const event={title:'Closing film',start:'2026-10-25T21:00:00+01:00',end:null,description:null,url:scan.website+'/events/closing',image:null,venueName:null,street:null,city:null,country:null,region:null,postal:null,lat:null,lng:null,online:false}
 assertEquals(programmeReject(event,scan),null)
 assertEquals(programmeReject({...event,start:'2025-10-25T21:00:00+01:00'},scan),'outside_edition')
})

Deno.test('co-organiser calendar date supersedes stale festival-week copy',()=>{
 const html='<meta property="og:title" content="„Free at Heart“ erzählt von Sebastian"><meta property="og:description" content="20.11.2026 @ 19:00">'
 const found=officialEvents(html,'https://csdmagdeburg.de/event/?id=30967',{...scan,name:'Harzer Queer Film Festival'})
 assertEquals(found.length,1);assertEquals(found[0].title,'Free at Heart')
 assertEquals(found[0].start,'2026-11-20T18:00:00.000Z')
 assertEquals(officialEvents(html,'https://csdmagdeburg.de/event/?id=30967',scan).length,0)
})

Deno.test('touring screenings remain scoped to city and validate published weekday against edition year',()=>{
 const html='<title>Test Film / queerfilmfestival</title><div class="row bopen"><div class="crewbl"><h5>Berlin</h5></div><div class="crewb"><p class="cfirst">Kino</p><p class="csecond">am Samstag 12. September, um 21:00 Uhr</p></div></div>'
 const current={...scan,city:'Berlin',start_date:'2026-09-10T00:00:00+02:00',end_date:'2026-09-16T00:00:00+02:00'}
 assertEquals(officialEvents(html,'https://queerfilmfestival.net/de/programm/test/',current).length,1)
 assertEquals(officialEvents(html,'https://queerfilmfestival.net/de/programm/test/',{...current,city:'Dresden'}).length,0)
 assertEquals(officialEvents(html.replace('Samstag','Freitag'),'https://queerfilmfestival.net/de/programm/test/',current).length,0)
})
Deno.test('Queersicht pagination cards retain early-morning local clocks and require current edition evidence',()=>{
 const html='<a href="/de/programm/themenschwerpunkte-2026">Theme</a><a class="spieltag" href="/de/film/shorts"><div class="filmdaten"><div class="details">Sonntag</div><div class="details">0:45</div><div class="details">Kino in der Reitschule</div></div><h1 class="filmtitel">Short films</h1></a>'
 const current={...scan,start_date:'2026-11-05T00:00:00+01:00',end_date:'2026-11-11T00:00:00+01:00'}
 assertEquals(officialEvents(html,'https://queersicht.ch/de/programm-offiziell',current)[0].start,'2026-11-07T23:45:00.000Z')
 assertEquals(officialEvents(html.replace('themenschwerpunkte-2026','themenschwerpunkte-2025'),'https://queersicht.ch/de/programm-offiziell',current).length,0)
})

Deno.test('Coast programme uses explicit 12-hour clock and published duration',()=>{
 const html='<div><h1>Reading</h1><p><span>16 October 2026</span><span>•</span><span>12:30pm</span><span>1 hour 30 min</span></p><p><span>Attenborough Centre</span></p></div>'
 const found=officialEvents(html,'https://coastisqueer.com/event/reading',{...scan,timezone:'Europe/London'})
 assertEquals(found.length,1);assertEquals(found[0].start,'2026-10-16T11:30:00.000Z')
 assertEquals(found[0].end,'2026-10-16T13:00:00.000Z')
})

Deno.test('Soura feature screenings and short blocks keep their separate programme identities',()=>{
 const html='<a href="https://sinematranstopia.com">SiNEMA TRANSTOPIA</a><div class="toggle"><h3 class="toggle-title">Feature Films</h3><a href="/home/program-2026/feature/">Feature</a><div class="date-duration-1"><p>Fri, Oct 2, 20:00</p></div></div><div class="toggle"><h3 class="toggle-title">Short Film Program 1: Crossing the Line</h3><a href="/home/program-2026/short/">Component short</a><div class="date-duration"><p>Fri, Oct 2, 18:00 – 74 mins</p></div></div>'
 const found=officialEvents(html,'https://sourafilmfest.com/program-2026/',scan)
 assertEquals(found.length,2);assertEquals(found.map(e=>e.title),['Feature','Short Film Program 1: Crossing the Line'])
})

Deno.test('Wicked Queer uses explicit CMS year, 12-hour clocks and venue city without borrowing film production year',()=>{
 const html='<h1 class="heading-5-copy-2">Film</h1><div class="wq-event-time">Sun, Nov 08 @ 12:00 pm<!--—Nov 08, 2026—--></div><div class="wq-event-time">Somerville Theatre</div><p>Produced 2025</p>'
 const current={...scan,name:'Wicked Queer',timezone:'America/New_York'}
 const url='https://www.queer.film/wickedqueer/wq-events/film'
 const event=officialEvents(html,url,current)[0]
 assertEquals(event.start,'2026-11-08T17:00:00.000Z');assertEquals(event.city,'Somerville')
 assertEquals(officialEvents(html.replace('12:00 pm','12:00 am'),url,current)[0].start,'2026-11-08T05:00:00.000Z')
 assertEquals(officialEvents(html.replace('<!--—Nov 08, 2026—-->',''),url,current).length,0)
 assertEquals(officialEvents(html,url,scan).length,0)
})

Deno.test('Wicked Queer crawl stays inside its festival on the shared Queer Film Institute host',()=>{
 const root='https://www.queer.film/wickedqueer/festival'
 assertEquals(programmeLinks('<a href="/wickedqueer/wq-events/film">Film</a><a href="/festivals/wicked-queer-43">Programme</a><a href="/queerfilmla/events/film">Film</a>',root,root),['https://www.queer.film/festivals/wicked-queer-43','https://www.queer.film/wickedqueer/wq-events/film'])
})
