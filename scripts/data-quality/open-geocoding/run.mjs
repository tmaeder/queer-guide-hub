#!/usr/bin/env node
import {writeFile,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'
import tzlookup from 'tz-lookup'
import {latestRelease,addressCandidates} from './catalogue.mjs'
import {managementClient,selectionSQL,applySQL,settleSQL} from './database.mjs'
import {selectAddressPoint,validPoint,parseAddress} from './match.mjs'

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const licenses=new Set(['CC0-1.0','CC-BY-4.0','CC-BY-3.0','ODC-PDDL-1.0'])
// Sources without a standard license whose terms were read and allow this use.
// Named one by one: other sources under the same kind of label stay held. See README.
const reviewed=new Map([['ch/countrywide','CH'],['National Address Database','US'],['NAD','US']])
export const acceptedPoint=point=>Boolean(point.sources?.length)&&point.sources.every(source=>
  licenses.has(source.license)||reviewed.get(source.dataset)===point.country)
export function decide(row,points) {
  let result=selectAddressPoint(row,points,acceptedPoint)
  if(result.outcome==='blocked_by_policy')return result
  if(result.point && !acceptedPoint(result.point)) {
    result={outcome:'license_not_accepted',held_sources:(result.point.sources||[]).map(source=>`${source.dataset} (${source.license})`)}
  }
  const patch={...result.patch}
  const field_sources={}
  if(!row.timezone?.trim()) {
    let timezone=row.city_timezone
    const latitude=row.latitude??patch.latitude,longitude=row.longitude??patch.longitude
    if(!timezone && latitude!=null && longitude!=null && validPoint({latitude:Number(latitude),longitude:Number(longitude)})) {
      try {timezone=tzlookup(Number(latitude),Number(longitude))}catch{ /* Unsupported point remains unresolved. */ }
    }
    if(timezone) {
      patch.timezone=timezone
      field_sources.timezone=row.city_timezone?'canonical_city':(row.latitude!=null&&row.longitude!=null?'existing_coordinates':'overture_address_point')
    }
  }
  return {...result,patch,field_sources}
}

export async function main(argv=process.argv.slice(2)) {
  process.umask(0o077)
  const {values}=parseArgs({args:argv,options:{apply:{type:'boolean',default:false},
    release:{type:'string'},report:{type:'string',default:'open-geocoding-report.csv'},
    limit:{type:'string',default:'20000'},input:{type:'string'},'points-output':{type:'string'}}})
  const limit=Number(values.limit)
  if(!Number.isInteger(limit)||limit<1||limit>100000)throw new Error('Limit must be 1–100000')
  if(values.input && values.apply)throw new Error('Offline inputs cannot apply changes')
  const release=values.release||await latestRelease()
  if(!/^20\d{2}-\d{2}-\d{2}\.\d+$/.test(release))throw new Error('Invalid release')
  const database=values.input?null:managementClient(process.env.SUPABASE_ACCESS_TOKEN,process.env.SUPABASE_PROJECT_REF)
  const rows=values.input?JSON.parse(await readFile(values.input,'utf8')):[]
  if(database)for(const [table,review] of [['venues','approved'],['events','all'],['venues','remaining'],['organizations','all'],['hotels','all']]) {
    let after='00000000-0000-0000-0000-000000000000'
    while(rows.length<limit) {
      const requested=Math.min(500,limit-rows.length)
      const page=await database(selectionSQL(table,release,after,requested,review))
      rows.push(...page)
      if(page.length<requested)break
      after=page.at(-1).id
    }
  }
  console.log(JSON.stringify({phase:'selected',release,rows:rows.length,parseable:rows.filter(parseAddress).length}))
  const points=await addressCandidates(rows,release)
  if(values['points-output'])await writeFile(values['points-output'],JSON.stringify(points),{mode:0o600,flag:'wx'})
  const byAddress=new Map()
  for(const point of points) {
    const key=point.country+'|'+String(point.number).replace(/\s/g,'').toLowerCase()
    if(!byAddress.has(key))byAddress.set(key,[])
    byAddress.get(key).push(point)
  }
  const planned=rows.map(row=>({row,result:decide(row,byAddress.get(row.country_code+'|'+parseAddress(row)?.number_key)||[])}))
  const header='entity_table,id,fingerprint,release,outcome,patch_sha256,point_sha256'
  const report=[header,...planned.map(({row,result})=>[row.entity_table,row.id,row.fingerprint,release,result.outcome,
    digest(result.patch||{}),digest(result.point||null)].join(','))].join('\n')+'\n'
  await writeFile(values.report,report,{mode:0o600})
  const counts={}
  for(const {result} of planned)counts[result.outcome]=(counts[result.outcome]||0)+1
  const held_sources={}
  for(const {result} of planned)for(const source of result.held_sources||[])held_sources[source]=(held_sources[source]||0)+1
  console.log(JSON.stringify({phase:'dry-run',release,candidates:points.length,counts,held_sources,report_sha256:digest(report)}))
  if(!values.apply)return
  const receipts={}
  const receiptPath=values.report.replace(/\.csv$/,'')+'-results.csv'
  await writeFile(receiptPath,'entity_table,id,outcome\n',{mode:0o600})
  for(const table of ['events','venues','organizations','hotels']) {
    const unchanged=planned.filter(({row,result})=>row.entity_table===table&&!Object.keys(result.patch||{}).length)
    for(let index=0;index<unchanged.length;index+=250) {
      const batch=unchanged.slice(index,index+250)
      const results=await database(settleSQL(table,batch,release))
      const byId=new Map(results.map(receipt=>[receipt.id,receipt.outcome]))
      const lines=[]
      for(const {row} of batch) {
        const outcome=byId.get(row.id)||'stale'
        receipts[outcome]=(receipts[outcome]||0)+1
        lines.push(`${row.entity_table},${row.id},${outcome}`)
      }
      await writeFile(receiptPath,lines.join('\n')+'\n',{flag:'a',mode:0o600})
    }
  }
  for(const {row,result} of planned.filter(({result})=>Object.keys(result.patch||{}).length)) {
    const receipt=await database(applySQL(row,result,release))
    if(receipt.length!==1||typeof receipt[0].outcome!=='string')throw new Error('Missing application receipt; reconcile before retrying')
    receipts[receipt[0].outcome]=(receipts[receipt[0].outcome]||0)+1
    await writeFile(receiptPath,`${row.entity_table},${row.id},${receipt[0].outcome}\n`,{flag:'a',mode:0o600})
  }
  console.log(JSON.stringify({phase:'applied',release,receipts}))
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Open geocoding stopped. Check provider/database availability; no automatic write retries.');process.exitCode=1})
