import type { getServiceClient } from '../_shared/supabase-client.ts'
import { fetchFestivalPage } from './fetch.ts'
import * as cheerio from 'npm:cheerio@1.0.0'

const DIRECTORY='https://queerscope.de/en/'
/** A festival stays on the worklist during hiatus or while its next dates are unknown. */
export async function checkMonitors(db: ReturnType<typeof getServiceClient>) {
  const {data:due,error}=await db.from('festival_programme_monitors').select('festival_id,source_urls')
    .is('retired_at',null).or(`last_checked_at.is.null,last_checked_at.lt.${new Date(Date.now()-3*86400000).toISOString()}`)
    .order('last_checked_at',{nullsFirst:true}).limit(1)
  if(error)throw error
  for(const monitor of due??[]) {
    const urls=(monitor.source_urls as string[]).slice(0,1), results=[]
    for(const url of urls) {
      try {
        const page=await fetchFestivalPage(url,url,'monitor')
        const hash=page.documentHash??[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(page.body)))].map(b=>b.toString(16).padStart(2,'0')).join('')
        results.push({url,status:'checked',sha256:hash})
      } catch(error) {results.push({url,status:'error',reason:(error as Error).message.slice(0,180)})}
    }
    const {error:save}=await db.from('festival_programme_monitors').update({last_checked_at:new Date().toISOString(),last_result:{sources:results,programme_coverage:'requires_count_verification'}}).eq('festival_id',monitor.festival_id)
    if(save)throw save
  }
  const {data:directory}=await db.from('festival_programme_directory').select('*').eq('url',DIRECTORY).maybeSingle()
  if(directory && (!directory.last_checked_at || Date.parse(directory.last_checked_at)<Date.now()-7*86400000)) {
    try {
      const page=await fetchFestivalPage(DIRECTORY,DIRECTORY),$=cheerio.load(page.body)
      const members=[...new Set($('a[href]').map((_,el)=>{try{const u=new URL($(el).attr('href')!,DIRECTORY);return u.hostname==='queerscope.de'&&u.pathname.startsWith('/festival/')?u.href:null}catch{return null}}).get())]
      if(!members.length)throw Error('Directory returned no festival members')
      const {error:save}=await db.from('festival_programme_directory').update({last_checked_at:new Date().toISOString(),last_result:{members,added:members.filter(u=>!(directory.member_urls??[]).includes(u))},member_urls:members}).eq('url',DIRECTORY)
      if(save)throw save
    } catch(error) {
      const {error:save}=await db.from('festival_programme_directory').update({last_checked_at:new Date().toISOString(),last_result:{error:(error as Error).message.slice(0,180)}}).eq('url',DIRECTORY)
      if(save)throw save
    }
  }
}
