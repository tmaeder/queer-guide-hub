import { strict as assert } from 'node:assert'
import { cityRecords, citySlugs, pageData, getPage } from './parse.ts'
import { eventTimestamp, normalize } from './normalize.ts'
const page = (body: string) => `<script>start({data: [{type:"data",data:${body}}]})</script>`
Deno.test('reads literal Svelte payload and sharing without executing JavaScript', () => {
  assert.deepEqual(pageData('<script>data: [(function(a){return {data:{name:a,latitude:-3}}})("Venue")];</script>'), [{ name: 'Venue', latitude: -3 }])
  assert.throws(() => pageData('<script>data: [globalThis.fetch("https://bad.example")];</script>'), /Executable/)
  assert.throws(() => pageData('<script>data: [(function(){fetch("x");return {}})()];</script>'), /Executable/)
  assert.throws(() => pageData(page('{"__proto__":{polluted:true}}')), /Unsafe/)
  assert.deepEqual(pageData('<script>data: [{data:{name:"ok"}}], form: null</script>'), [{name:'ok'}])
  assert.throws(() => pageData('<html>rate limited</html>'), /missing/)
})
Deno.test('discovers every active city and refuses malformed directory responses', () => {
  assert.deepEqual(citySlugs(page('{cities:[{slug:"zurich",status:"active"},{slug:"bern",status:"inactive"},{slug:"amsterdam",status:"active"}]}')), ['amsterdam', 'zurich'])
  assert.throws(() => cityRecords(page('{city:{slug:"other"},listings:[]}'), 'zurich', 'https://www.lavenderatlas.com/zurich'), /Unexpected/)
  assert.throws(() => citySlugs(page('{cities:[{slug:"../private",status:"active"}]}')), /Invalid/)
})
Deno.test('source UUIDs, undated review and day precision survive normalization', () => {
  const raw = { id:'00000000-0000-4000-8000-000000000001', name:'Film Pride',slug:'film-pride', categories:['pride'], _city:{name:'Zurich',slug:'zurich',country_code:'CH',lat:47.37,lng:8.54} }
  assert.equal(normalize(raw)!.table, 'venues')
  const n = normalize({...raw, description:'Annual Pride festival'})!
  assert.equal(n.normalized.sourceId,raw.id)
  assert.equal(n.table,'events');assert.equal(n.needs_review,true);assert.equal(n.normalized.start_date,undefined)
  assert.equal(eventTimestamp('2027-06-12',null,'Europe/Zurich'),'2027-06-12')
  assert.equal(eventTimestamp('2027-06-12','20:00','Europe/Zurich'),'2027-06-12T18:00:00.000Z')
  assert.throws(()=>eventTimestamp('2027-02-30',null,'UTC'),/Invalid/)
  assert.throws(()=>eventTimestamp('2027-03-28','02:30','Europe/Zurich'),/Nonexistent/)
  const event=normalize({...raw,_kind:'event',title:'Festival',start_date:'2027-06-12',start_time:'20:00',end_date:'2027-06-12',end_time:null})!
  assert.equal(event.normalized.end_date,undefined)
})
Deno.test('refuses private or redirected URLs and HTTP errors', async () => {
  await assert.rejects(()=>getPage('http://127.0.0.1/'),/Unexpected/)
  await assert.rejects(()=>getPage('https://www.lavenderatlas.com/a?url=private'),/Unexpected/)
  await assert.rejects(()=>getPage('https://www.lavenderatlas.com/a',async()=>new Response('retry',{status:429}) as never),/429/)
})
