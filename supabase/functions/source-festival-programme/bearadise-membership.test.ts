import { assertEquals } from 'jsr:@std/assert'
import { bearadiseGuideMembership, ibffSchedule, programmeMembershipFields } from './bearadise-membership.ts'
import { programmeEvents, programmeReject, type FestivalScan } from './parse.ts'
import { BEARADISE_GUIDE, BEARADISE_IBFF, bearadiseProgrammeHeld } from '../_shared/bearadise-programme-scope.ts'
const scan:FestivalScan={festival_id:'festival',edition_id:'edition',name:'IBFF',edition_title:'IBFF Bear Week 2027',website:BEARADISE_IBFF,programme_url:BEARADISE_GUIDE,start_date:'2027-01-22',end_date:'2027-01-31',city:'Puerto Vallarta',country:'MX',timezone:'America/Mexico_City',pending_urls:[],visited_urls:[],lease_token:''}
const org=(name:string,url:string)=>({'@type':'Organization',name,url})
const own=org('Bearadise','https://bearadisemx.com')
const industry=org('Industry Nightclub','https://industryclubpv.com/')
const beef=org('Beef Dip','https://beefdip.com/')
const mantamar=org('Mantamar','https://mantamarvallarta.com/')
const page=(events:unknown[])=>'<script type="application/ld+json">'+JSON.stringify(events)+'</script>'
const event=(name:string,start:string,end:string|null,venue:string,organizer:unknown)=>({'@type':'Event',name,startDate:start,endDate:end,location:{'@type':'Place',name:venue},organizer})
const data=[
 ['Fri Jan 22','Welcome Pool Party','1:00 – 7:00 PM · Cheeky Pool Club','IBFF Welcome Pool Party','2027-01-22T13:00:00-06:00','2027-01-22T19:00:00-06:00','Cheeky Pool Club',own],
 ['Sat Jan 23','Pool party: Bears Gone Bare','1:00 – 7:00 PM · Cheeky Pool Club','IBFF Pool Party: Bears Gone Bare','2027-01-23T13:00:00-06:00','2027-01-23T19:00:00-06:00','Cheeky Pool Club',own],
 ['Sun Jan 24','Pool party: Naughty Bears','1:00 – 7:00 PM · Cheeky Pool Club','IBFF Pool Party: Naughty Bears','2027-01-24T13:00:00-06:00','2027-01-24T19:00:00-06:00','Cheeky Pool Club',own],
 ['Mon Jan 25','Love Boat','2:30 – 7:30 PM · Las Caletitas','Bearadise Love Boat','2027-01-25T14:30:00-06:00','2027-01-25T19:30:00-06:00','Las Caletitas',own],
 ['Mon Jan 25','Roughhouse','10:00 PM – 3:00 AM · Industry Nightclub','Roughhouse','2027-01-25T22:00:00-06:00','2027-01-26T03:00:00-06:00','Industry Nightclub',[own,industry]],
 ['Tue Jan 26','Tummy Tuesday','4:00 – 6:00 PM','Tummy Tuesday PV','2027-01-26T16:00:00-06:00','2027-01-26T18:00:00-06:00','Diablos & Daddies',own],
 ['Wed Jan 27','Bears in Heat','11:00 PM – 4:00 AM · Industry Nightclub','Bears in Heat','2027-01-27T23:00:00-06:00','2027-01-28T04:00:00-06:00','Industry Nightclub',[own,industry]],
 ['Thu Jan 28','Bearadise Beach','4:00 – 11:30 PM · Majahuitas','Bearadise Beach','2027-01-28T16:00:00-06:00','2027-01-28T23:30:00-06:00','Majahuitas',own],
 ['Fri Jan 29','Pool party: Furry & Frisky','1:00 – 7:00 PM · Cheeky Pool Club','IBFF Pool Party: Furry & Frisky','2027-01-29T13:00:00-06:00','2027-01-29T19:00:00-06:00','Cheeky Pool Club',own],
 ['Sat Jan 30','Pool party: Unleashed','1:00 – 7:00 PM · Cheeky Pool Club','IBFF Pool Party: Unleashed','2027-01-30T13:00:00-06:00','2027-01-30T19:00:00-06:00','Cheeky Pool Club',own],
 ['Sun Jan 31','Pool party: Splash Me Daddy','1:00 – 7:00 PM · Cheeky Pool Club','IBFF Pool Party: Splash Me Daddy','2027-01-31T13:00:00-06:00','2027-01-31T19:00:00-06:00','Cheeky Pool Club',own],
] as const
const dedicatedHtml='<p>IBFF Bear Week · Jan 22–31, 2027</p><h2>The week at a glance</h2><ol>'+data.map(([day,title,clock])=>'<li><span>'+day+'</span><span><span>'+title+'</span><span>'+clock+'</span></span></li>').join('')+'</ol>'
const authored=data.map(([, , ,name,start,end,venue,organizer])=>event(name,start,end,venue,organizer))
const guideEvent=(obj:unknown)=>programmeEvents(page([obj]),BEARADISE_GUIDE).events[0]

Deno.test('all eleven authored IBFF occurrences, including two exact cohosts, have unique dedicated date/title/time proof',()=>{
 const dedicated=ibffSchedule(dedicatedHtml,BEARADISE_IBFF,scan)
 assertEquals(dedicated?.rows.length,11)
 for(const item of programmeEvents(page(authored),BEARADISE_GUIDE).events){
  const proof=bearadiseGuideMembership(item,scan,BEARADISE_GUIDE,dedicated)
  assertEquals(proof?.status,'verified',item.title)
  assertEquals(proof?.dedicated?.url,BEARADISE_IBFF)
  assertEquals(programmeMembershipFields(scan,false,proof).parent_event_id,scan.edition_id)
  assertEquals(programmeReject(item,scan),null)
 }
})
Deno.test('independent Beef Dip, Mantamar and Industry week passes remain viewable review candidates, never festival members',()=>{
 const dedicated=ibffSchedule(dedicatedHtml,BEARADISE_IBFF,scan)
 for(const item of [
  event('Booze Cruise','2027-01-29T09:00:00-06:00',null,'The Pier by Hotel Delfin',beef),
  event('Drag Brunch + Rooftop Pool','2027-01-31T11:00:00-06:00',null,'Tryst Hotel',beef),
  event('Mantamar Bear Week 2027','2027-01-25T10:00:00-06:00','2027-01-25T20:00:00-06:00','Mantamar Beach Club',mantamar),
  event('Industry Bearfest 2027','2027-01-27T23:00:00-06:00','2027-01-28T04:00:00-06:00','Industry Nightclub',industry),
 ]){
  const e=guideEvent(item),proof=bearadiseGuideMembership(e,scan,BEARADISE_GUIDE,dedicated)
  assertEquals(proof?.status,'independent_promoter')
  const fields=programmeMembershipFields(scan,false,proof)
  assertEquals(fields.parent_event_id,undefined)
  assertEquals(fields.metadata.edition_id,undefined)
  assertEquals(fields.metadata.festival_id,undefined)
  assertEquals(fields.metadata.programme_membership?.intended_festival_id,scan.festival_id)
  assertEquals(programmeReject(e,scan),null)
  assertEquals(bearadiseProgrammeHeld({metadata:{url:BEARADISE_GUIDE,programme_membership:proof}}),true)
 }
})
Deno.test('unknown/conflicting organizer, incorrect name/URL, wrong date/clock, wrong edition/page or missing dedicated proof fail closed',()=>{
 const dedicated=ibffSchedule(dedicatedHtml,BEARADISE_IBFF,scan)!
 const one=authored[0]
 const invalid=[
  {...one,organizer:undefined},{...one,organizer:org('Bearadise','https://unrelated.example')},
  {...one,organizer:[own,beef]},{...one,name:'Another Pool Party'},
  {...one,startDate:'2027-01-22T14:00:00-06:00'}, {...one,endDate:'2027-01-22T20:00:00-06:00'},
  {...one,location:{'@type':'Place',name:'Different venue'}},
 ]
 for(const obj of invalid)assertEquals(bearadiseGuideMembership(guideEvent(obj),scan,BEARADISE_GUIDE,dedicated)?.status,'unverified')
 const conflicting=programmeEvents(page([one,{...one,organizer:beef}]),BEARADISE_GUIDE).events[0]
 assertEquals(conflicting.publisherOrganizers,null)
 assertEquals(bearadiseGuideMembership(conflicting,scan,BEARADISE_GUIDE,dedicated)?.status,'unverified')
 assertEquals(bearadiseGuideMembership(guideEvent(one),scan,BEARADISE_GUIDE,null)?.status,'unverified')
 assertEquals(bearadiseGuideMembership(guideEvent(one),{...scan,website:'https://bearadisemx.com/en/festivals/bear-pride'},BEARADISE_GUIDE,dedicated)?.status,'unverified')
 assertEquals(ibffSchedule(dedicatedHtml.replace('2027</p>','2028</p>'),BEARADISE_IBFF,scan),null)
 assertEquals(ibffSchedule(dedicatedHtml,'https://bearadisemx.com/en/bear-week',scan),null)
 assertEquals(bearadiseGuideMembership(guideEvent(one),scan,BEARADISE_GUIDE,{...dedicated,rows:[...dedicated.rows,dedicated.rows[0]]})?.status,'unverified')
 assertEquals(bearadiseProgrammeHeld({metadata:{url:BEARADISE_GUIDE}}),true)
})
Deno.test('unrelated Aspen-style programme keeps existing parser contract with no organizer annotation or hold',()=>{
 const url='https://aspen.example/programme'
 const e=programmeEvents(page([authored[0]]),url).events[0]
 assertEquals(e.publisherOrganizers,undefined)
 assertEquals(bearadiseGuideMembership(e,{...scan,website:url},url,null),undefined)
 assertEquals(bearadiseProgrammeHeld({metadata:{url}}),false)
})
