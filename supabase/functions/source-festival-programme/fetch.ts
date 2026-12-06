import { assertPublicHttpUrl } from '../_shared/ssrf-guard.ts'
import { festivalUrl } from './parse.ts'

const MAX_PDF_BYTES = 8000000
const MAX_HTML_BYTES = 1500000
const UA = 'QueerGuideBot/1.0 (+https://queer.guide)'

/** Validate DNS as well as literals; every redirect remains on the festival host. */
async function publicHost(url: URL) {
  const records = await Promise.allSettled([
    Deno.resolveDns(url.hostname, 'A'), Deno.resolveDns(url.hostname, 'AAAA'),
  ])
  const addresses = records.flatMap((r) => r.status === 'fulfilled' ? r.value : [])
  if (!addresses.length) throw new Error('Festival hostname did not resolve')
  for (const ip of addresses) assertPublicHttpUrl(`https://${ip.includes(':') ? `[${ip}]` : ip}/`)
}

export interface ProgrammePage { body: string; url: string; nextUrl?: string; pdfPage?: number; requiresOcr?: boolean; documentHash?: string }

export async function fetchFestivalPage(raw: string, root: string, mode: 'page' | 'monitor' = 'page'): Promise<ProgrammePage> {
  let url = festivalUrl(raw, root)
  const pageNumber=Number(url.searchParams.get('__qg_pdf_page')??1)
  if(!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>150)throw Error('Invalid PDF page cursor')
  url.searchParams.delete('__qg_chunk')
  url.searchParams.delete('__qg_pdf_page')
  for (let hop = 0; hop < 4; hop++) {
    await publicHost(url)
    const response = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': UA },
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location) throw new Error('Festival redirect has no destination')
      url = festivalUrl(new URL(location, url).href, root)
      continue
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Festival website HTTP ${response.status}`)
    }
    const type = response.headers.get('content-type') ?? ''
    if (/application\/pdf/i.test(type)) {
      const reader = response.body?.getReader()
      if (!reader) throw Error('Empty PDF response')
      const chunks: Uint8Array[] = []; let bytes=0
      try { for (;;) { const {done,value}=await reader.read(); if(done)break; bytes+=value.length; if(bytes>MAX_PDF_BYTES)throw Error('PDF exceeds 8 MB'); chunks.push(value) } } finally { await reader.cancel().catch(()=>undefined) }
      const data=new Uint8Array(bytes); let offset=0; for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length}
      if(mode==='monitor') {
        const hash=await crypto.subtle.digest('SHA-256',data)
        return {body:'',url:url.href,documentHash:[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('')}
      }
      const {getDocumentProxy}=await import('npm:unpdf@1.4.0')
      const pdf=await getDocumentProxy(data,{maxImageSize:1000000,isEvalSupported:false,useSystemFonts:false})
      try {
        if(pdf.numPages>150)throw Error('PDF exceeds 150 pages')
        if(pageNumber>pdf.numPages)throw Error('PDF page cursor exceeds document')
        const page=await pdf.getPage(pageNumber),content=await page.getTextContent()
        const text=content.items.map(item=>'str' in item?item.str:'').join(' ')
        const next=new URL(url);next.searchParams.set('__qg_pdf_page',String(pageNumber+1))
        return {body:`<section data-pdf-page="${pageNumber}">${text.replaceAll('&','&amp;').replaceAll('<','&lt;')}</section>`,
          url:url.href,pdfPage:pageNumber,requiresOcr:text.trim().length<30,...(pageNumber<pdf.numPages?{nextUrl:next.href}:{})}
      } finally {await pdf.destroy()}
    }
    if (!/text\/(html|calendar|plain)|application\/(xhtml|ld\+json|json)/i.test(type)) {
      await response.body?.cancel()
      throw new Error('Unsupported programme document type')
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Empty programme response')
    const decoder = new TextDecoder()
    let bytes = 0, body = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > MAX_HTML_BYTES) throw new Error('Programme page exceeds 1.5 MB')
        body += decoder.decode(value, { stream: true })
      }
      body += decoder.decode()
    } finally { await reader.cancel().catch(() => undefined) }
    if (/<title[^>]*>[^<]*(access denied|just a moment|security check|verify you are human)/i.test(body)) {
      throw new Error('Festival website blocks automated access')
    }
    return { body, url: url.href }
  }
  throw new Error('Too many festival website redirects')
}
