import * as cheerio from 'npm:cheerio@1.0.0'
import type { JsonLdEvent } from '../_shared/jsonld-event.ts'
import { BEARADISE_GUIDE, BEARADISE_IBFF, BEARADISE_MEMBERSHIP_POLICY, isBearadiseGuide, isBearadiseIbff } from '../_shared/bearadise-programme-scope.ts'
import type { FestivalScan } from './parse.ts'
import { localDateTime } from './official.ts'

type ScheduleRow = { title: string; date: string; start: string; end: string; venue: string | null; published_clock: string; published_day: string }
export type IbffSchedule = {url:string;edition_start:string;edition_end:string;rows:ScheduleRow[]}
export type ProgrammeMembership = {
  policy:string;status:'verified'|'independent_promoter'|'unverified';reason:string;guide_url:string;
  intended_festival_id:string;intended_edition_id:string;organizers:JsonLdEvent['publisherOrganizers'];
  dedicated?: Omit<IbffSchedule,'rows'> & {row:ScheduleRow}
}
const clean=(v:string)=>v.replace(/\s+/g,' ').trim()
const key=(v:string)=>clean(v).toLowerCase()
function promoter(o:{name:string;url:string}):string|null {
  try {
    const u=new URL(o.url)
    if(u.protocol!=='https:' || u.username || u.password || u.port || u.search || u.hash || u.pathname!=='/')return null
    const host=u.hostname.replace(/^www\./,'')
    const identities:Record<string,string>={'Bearadise':'bearadisemx.com','Industry Nightclub':'industryclubpv.com','Beef Dip':'beefdip.com','Mantamar':'mantamarvallarta.com'}
    return identities[o.name]===host?o.name:null
  }catch{return null}
}
function titleKey(title:string):string {
  const t=key(title).replace(/^ibff /,'')
  if(t==='bearadise love boat')return 'love boat'
  if(t==='tummy tuesday pv')return 'tummy tuesday'
  return t
}
function clockRange(value:string):[string,string]|null {
  const m=/^(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[–—-]\s*(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(clean(value))
  if(!m)return null
  const clock=(h:string,minute:string,meridiem:string)=>{
    const hour=Number(h),min=Number(minute)
    if(hour<1||hour>12||min>59)return null
    return String(hour%12+(meridiem.toUpperCase()==='PM'?12:0)).padStart(2,'0')+':'+minute
  }
  const from=clock(m[1],m[2],m[3]??m[6]),until=clock(m[4],m[5],m[6])
  if(!from||!until||from===until||(!m[3]&&until<from))return null
  return [from,until]
}
function validDate(date:string):boolean {return Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date}

/** The dedicated IBFF programme supplies the year/range and one exact
 * occurrence row per date/title/time. Never infer an edition from the guide. */
export function ibffSchedule(html:string,url:string,scan:FestivalScan):IbffSchedule|null {
  if(!isBearadiseIbff(url)||!isBearadiseIbff(scan.website)||!scan.timezone)return null
  const $=cheerio.load(html)
  const headers=$('p').map((_,p)=>clean($(p).text())).get().filter(t=>/^IBFF Bear Week · Jan \d{1,2}[–—-]\d{1,2}, 20\d{2}$/.test(t))
  if(headers.length!==1)return null
  const range=/^IBFF Bear Week · Jan (\d{1,2})[–—-](\d{1,2}), (20\d{2})$/.exec(headers[0])!
  const date=(day:string)=>range[3]+'-01-'+day.padStart(2,'0')
  const from=date(range[1]),until=date(range[2])
  if(!validDate(from)||!validDate(until)||from!==scan.start_date.slice(0,10)||until!==scan.end_date.slice(0,10))return null
  const headings=$('h2').filter((_,h)=>clean($(h).text())==='The week at a glance')
  if(headings.length!==1)return null
  const list=headings.next('ol')
  if(list.length!==1||list.children('li').length>40)return null
  const rows:ScheduleRow[]=[]
  list.children('li').each((_,li)=>{
    const entry=$(li).children('span')
    if(entry.length!==2)return
    const published_day=clean(entry.eq(0).text())
    const day=/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) Jan (\d{1,2})$/.exec(published_day)
    const d=day&&date(day[2]);if(!d||!validDate(d)||d<from||d>until)return
    if(new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'UTC'}).format(new Date(d))!==day[1])return
    const fields=entry.eq(1).children('span')
    const title=clean(fields.eq(0).text()),published_clock=clean(fields.eq(1).text())
    const [time,venue]=published_clock.split(' · ')
    const clocks=clockRange(time)
    if(!title||!clocks||published_clock.split(' · ').length>2)return
    // Missing venue is acceptable for the dedicated Tummy Tuesday row only;
    // its membership is proved by exact date/title/clock, not its venue.
    if(!venue&&titleKey(title)!=='tummy tuesday')return
    const next=clocks[1]<clocks[0]?new Date(Date.parse(d)+86400000).toISOString().slice(0,10):d
    try {rows.push({title,date:d,start:localDateTime(d,clocks[0],scan.timezone!),end:localDateTime(next,clocks[1],scan.timezone!),venue:venue??null,published_day,published_clock})}catch{/* invalid/ambiguous clock */}
  })
  return rows.length?{url:BEARADISE_IBFF,edition_start:from,edition_end:until,rows}:null
}
export function bearadiseGuideMembership(event:JsonLdEvent,scan:FestivalScan,pageUrl:string|undefined,dedicated:IbffSchedule|null):ProgrammeMembership|undefined{
  if(![pageUrl,event.sourcePage,event.url].some(isBearadiseGuide))return undefined
  const organizers=event.publisherOrganizers??null
  const base={policy:BEARADISE_MEMBERSHIP_POLICY,guide_url:BEARADISE_GUIDE,
    intended_festival_id:scan.festival_id,intended_edition_id:scan.edition_id,organizers}
  const names=organizers?.map(promoter)??[]
  const authored=names.length===1&&names[0]==='Bearadise'
  const cohost=names.length===2&&names.includes('Bearadise')&&names.includes('Industry Nightclub')
  if(!authored&&!cohost){
    const independent=names.length===1&&names[0]!==null&&names[0]!=='Bearadise'
    return {...base,status:independent?'independent_promoter':'unverified',reason:independent?'Named independent promoter in the city-wide guide':'Organizer membership is missing or ambiguous'}
  }
  if(!isBearadiseIbff(scan.website)||!dedicated||!isBearadiseIbff(dedicated.url)||dedicated.edition_start!==scan.start_date.slice(0,10)||dedicated.edition_end!==scan.end_date.slice(0,10))
    return {...base,status:'unverified',reason:'Dedicated IBFF programme for this exact edition was not corroborated'}
  const rows=dedicated.rows.filter(r=>titleKey(r.title)===titleKey(event.title)&&Date.parse(r.start)===Date.parse(event.start)&&
    !!event.end&&Date.parse(r.end)===Date.parse(event.end)&&r.date===event.start.slice(0,10)&&
    (r.venue===null?titleKey(r.title)==='tummy tuesday':typeof event.venueName==='string'&&key(r.venue)===key(event.venueName)))
  if(rows.length!==1)return {...base,status:'unverified',reason:'No unique exact occurrence in the dedicated IBFF programme'}
  return {...base,status:'verified',reason:'Exact organizer and dedicated IBFF occurrence corroborated',dedicated:{
    url:dedicated.url,edition_start:dedicated.edition_start,edition_end:dedicated.edition_end,row:rows[0]}}
}

/** Keep the intended edition as provenance only until membership is proved. */
export function programmeMembershipFields(scan:FestivalScan,editionCandidate:boolean,membership?:ProgrammeMembership) {
  const held=!!membership&&membership.status!=='verified'
  return {
    parent_event_id:editionCandidate||held?undefined:scan.edition_id,
    metadata:{
      festival_id:held?undefined:scan.festival_id,
      edition_id:editionCandidate||held?undefined:scan.edition_id,
      edition_candidate:editionCandidate,
      ...(membership?{programme_membership:membership}:{}),
      ...(held?{manual_review_required:true,hard_blocker:true}:{}),
      ...(editionCandidate||held?{}:{parent_ref:{name:scan.edition_title,url:scan.website,type:'Festival'}}),
    },
  }
}
