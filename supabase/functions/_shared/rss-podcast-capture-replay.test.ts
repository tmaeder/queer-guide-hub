import { assertEquals } from 'jsr:@std/assert'
import { isRssPodcastCapture, settledRssPodcastCaptures } from './rss-podcast-capture-replay.ts'
const url = 'https://publisher.example/episode/1'
const raw = {url,source_id:'source-id',media_type:'podcast',title:'Episode One',content:'Publisher text',audio_url:'https://publisher.example/audio/1',podcast_transcript_links:[]}
const row = {source_entity_id:url,raw_data:raw,normalized_data:{sourceId:url,description:raw.content},source_type:'rss-news'}
Deno.test('RSS podcasts never enter old text-only branch, nonpodcasts and other sources retain it',()=>{
  assertEquals(isRssPodcastCapture('rss-news',row),true)
  assertEquals(isRssPodcastCapture('other',row),false)
  assertEquals(isRssPodcastCapture('rss-news',{...row,raw_data:{...raw,media_type:'article'}}),false)
})
Deno.test('exact read-only proof carries full raw payload, returns only exact same request identity',async()=>{
  const seen:unknown[]=[]
  const settled=await settledRssPodcastCaptures([row],items=>{
    seen.push(...items)
    return Promise.resolve({data:[{source_entity_id:url,source_id:'source-id'}],error:null})
  })
  assertEquals(seen,[{id:url,raw,normalized:row.normalized_data}])
  assertEquals([...settled],[url])
})
Deno.test('changed podcast capture remains eligible for existing pipeline; errors or ambiguous results fail open',async()=>{
  const changed={...row,raw_data:{...raw,audio_url:'https://publisher.example/audio/2'}}
  const lookup=(items:{raw:Record<string,unknown>}[])=>Promise.resolve({data:items[0].raw.audio_url===raw.audio_url?[{source_entity_id:url,source_id:'source-id'}]:[],error:null})
  assertEquals([...(await settledRssPodcastCaptures([changed],lookup))],[])
  const concurrent=await Promise.all([settledRssPodcastCaptures([row],lookup),settledRssPodcastCaptures([row],lookup)])
  assertEquals(concurrent.map(x=>[...x]),[[url],[url]])
  assertEquals([...(await settledRssPodcastCaptures([row],()=>Promise.reject(new Error('network'))))],[])
  for(const data of [null,{source_entity_id:url},[{source_entity_id:url,source_id:'other-source'}],[{source_entity_id:url,source_id:'source-id'},{source_entity_id:url,source_id:'source-id'}]]) {
    assertEquals([...(await settledRssPodcastCaptures([row],()=>Promise.resolve({data,error:null})))],[])
  }
  let calls=0
  assertEquals([...(await settledRssPodcastCaptures([row,changed],()=>{calls++;return Promise.resolve({data:[],error:null})}))],[])
  assertEquals(calls,0)
})
Deno.test('requests are bounded; invalid or oversized capture is not silently settled',async()=>{
  const rows=Array.from({length:43},(_,i)=>({...row,source_entity_id:url+'/'+i,raw_data:{...raw,url:url+'/'+i}}))
  const sizes:number[]=[]
  await settledRssPodcastCaptures(rows,items=>{sizes.push(items.length);return Promise.resolve({data:[],error:null})})
  assertEquals(sizes,[20,20,3])
  let calls=0
  await settledRssPodcastCaptures([{...row,raw_data:{...raw,content:'x'.repeat(300000)}}],()=>{calls++;return Promise.resolve({data:[],error:null})})
  assertEquals(calls,0)
})
