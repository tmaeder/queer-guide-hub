import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { PDFDocument } from 'npm:pdf-lib@1.17.1'
import { fetchFestivalPage } from './fetch.ts'
import { programmeRoot, type FestivalScan } from './parse.ts'

const ROOT='https://festival.example.org/'
async function pdf(texts:string[]) {
  const doc=await PDFDocument.create()
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z'));doc.setModificationDate(new Date('2026-01-01T00:00:00Z'))
  for(const text of texts){const page=doc.addPage();if(text)page.drawText(text)}
  return await doc.save()
}
async function publisher(run:()=>Promise<void>,response:()=>Response) {
  const savedFetch=globalThis.fetch,savedDns=Deno.resolveDns
  globalThis.fetch=(()=>Promise.resolve(response())) as typeof fetch
  Deno.resolveDns=((_:string,type:string)=>Promise.resolve(type==='A'?['93.184.216.34']:[])) as typeof Deno.resolveDns
  try {await run()}finally{globalThis.fetch=savedFetch;Deno.resolveDns=savedDns}
}

Deno.test('PDF extraction returns one page and preserves canonical source and complete continuation',async()=>{
  const data=await pdf(['FIRST readable programme page with published dates','SECOND readable programme page with different events','LAST readable programme page with final events'])
  await publisher(async()=>{
    const second=await fetchFestivalPage(ROOT+'programme.pdf?download=1&__qg_pdf_page=2&__qg_chunk=3',ROOT)
    assert(second.body.includes('SECOND'));assert(!second.body.includes('FIRST'));assert(!second.body.includes('LAST'))
    assertEquals(second.url,ROOT+'programme.pdf?download=1')
    assertEquals(second.nextUrl,ROOT+'programme.pdf?download=1&__qg_pdf_page=3')
    assertEquals(second.requiresOcr,false)
    const last=await fetchFestivalPage(second.nextUrl!,ROOT)
    assert(last.body.includes('LAST'));assertEquals(last.nextUrl,undefined)
    await assertRejects(()=>fetchFestivalPage(ROOT+'programme.pdf?__qg_pdf_page=4',ROOT),Error,'exceeds document')
  },()=>new Response(data.slice(),{headers:{'Content-Type':'application/pdf'}}))
})

Deno.test('blank PDF cover does not discard subsequent readable pages; 150th page stays reachable',async()=>{
  const data=await pdf(['',...Array.from({length:149},(_,i)=>`Readable festival programme page ${i+2} with source text`)])
  await publisher(async()=>{
    const first=await fetchFestivalPage(ROOT+'programme.pdf',ROOT)
    assertEquals(first.requiresOcr,true);assertEquals(first.nextUrl,ROOT+'programme.pdf?__qg_pdf_page=2')
    const final=await fetchFestivalPage(ROOT+'programme.pdf?__qg_pdf_page=150',ROOT)
    assert(final.body.includes('page 150'));assertEquals(final.nextUrl,undefined)
  },()=>new Response(data.slice(),{headers:{'Content-Type':'application/pdf'}}))
})

Deno.test('PDF monitors hash whole document when later pages change',async()=>{
  let data=await pdf(['Identical readable first page with programme heading','Initial readable second page with programme text'])
  await publisher(async()=>{
    const first=await fetchFestivalPage(ROOT+'programme.pdf',ROOT)
    const before=await fetchFestivalPage(ROOT+'programme.pdf',ROOT,'monitor')
    data=await pdf(['Identical readable first page with programme heading','Changed readable second page with different source events'])
    const after=await fetchFestivalPage(ROOT+'programme.pdf',ROOT,'monitor')
    assertEquals((await fetchFestivalPage(ROOT+'programme.pdf',ROOT)).body,first.body)
    assert(before.documentHash&&after.documentHash&&before.documentHash!==after.documentHash)
    assertEquals(before.body,'');assertEquals(after.body,'')
  },()=>new Response(data.slice(),{headers:{'Content-Type':'application/pdf'}}))
})

Deno.test('HTML byte ceiling is 1.5MB and invalid PDF cursor never reaches publisher',async()=>{
  await publisher(async()=>{
    await assertRejects(()=>fetchFestivalPage(ROOT+'programme',ROOT),Error,'1.5 MB')
    await assertRejects(()=>fetchFestivalPage(ROOT+'programme?__qg_pdf_page=-1',ROOT),Error,'Invalid PDF page cursor')
  },()=>new Response('x'.repeat(1500001),{headers:{'Content-Type':'text/html'}}))
  await publisher(async()=>{assertEquals((await fetchFestivalPage(ROOT+'programme',ROOT)).body.length,1500000)},
    ()=>new Response('x'.repeat(1500000),{headers:{'Content-Type':'text/html'}}))
})

Deno.test('PDF continuation keeps explicitly enrolled organiser scope and refuses external redirects',async()=>{
  const scan={website:ROOT,monitor_urls:['https://venue.example.org/programme.pdf']} as FestivalScan
  assertEquals(programmeRoot('https://venue.example.org/programme.pdf?__qg_pdf_page=2&__qg_chunk=1',scan),scan.monitor_urls![0])
  await publisher(async()=>{
    await assertRejects(()=>fetchFestivalPage(ROOT+'programme',ROOT),Error,'External programme link refused')
  },()=>new Response(null,{status:302,headers:{Location:'https://other.example.org/programme'}}))
})

Deno.test('real scan checkpoints one page, retains pending work, and retries failures without clearing completed pages',async()=>{
  const savedServe=Object.getOwnPropertyDescriptor(Deno,'serve')!
  Object.defineProperty(Deno,'serve',{configurable:true,writable:true,value:(_:unknown)=>({})})
  try {
    const {scanFestival}=await import('./index.ts')
    const base={festival_id:'festival',edition_id:'edition',name:'Fixture',edition_title:'Fixture 2027',website:ROOT,programme_url:null,
      start_date:'2027-06-01',end_date:'2027-06-30',city:null,country:null,timezone:'Europe/Zurich',lease_token:'lease',
      pending_urls:[ROOT+'one.ics',ROOT+'two.ics'],visited_urls:[ROOT+'prior.ics']} as FestivalScan
    const largePdf=await pdf(Array.from({length:150},(_,i)=>`Readable published programme page ${i+1} with festival source text`))
    let saved:Record<string,unknown>={}
    const db={from:(table:string)=>{assertEquals(table,'festival_programme_scans');return {update:(value:Record<string,unknown>)=>{
      saved=value;return {eq:()=>({eq:()=>Promise.resolve({error:null})})}
    }}}} as unknown as Parameters<typeof scanFestival>[0]
    await publisher(async()=>{
      const frontier={...base,pending_urls:[ROOT+'programme.pdf?__qg_pdf_page=150'],
        visited_urls:Array.from({length:149},(_,i)=>ROOT+`programme.pdf?__qg_pdf_page=${i+1}`)}
      const result=await scanFestival(db,frontier,true,Date.now()+100000)
      assertEquals(result.pages,1);assertEquals(result.total_pages,150);assertEquals(result.remaining_pages,0)
    },()=>new Response(largePdf.slice(),{headers:{'Content-Type':'application/pdf'}}))
    await publisher(async()=>{
      const result=await scanFestival(db,base,false,Date.now()+100000)
      assertEquals(result.pages,1);assertEquals(result.status,'partial')
      assertEquals(saved.pending_urls,[ROOT+'two.ics']);assertEquals(saved.visited_urls,[ROOT+'prior.ics',ROOT+'one.ics'])
    },()=>new Response('BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR',{headers:{'Content-Type':'text/calendar'}}))
    await publisher(async()=>{
      const result=await scanFestival(db,base,false,Date.now()+100000)
      assertEquals(result.pages,1);assertEquals(result.status,'partial_error')
      assertEquals(saved.pending_urls,[ROOT+'two.ics',ROOT+'one.ics']);assertEquals(saved.visited_urls,[ROOT+'prior.ics'])
    },()=>new Response('temporary failure',{status:503}))
  }finally{Object.defineProperty(Deno,'serve',savedServe)}
})
