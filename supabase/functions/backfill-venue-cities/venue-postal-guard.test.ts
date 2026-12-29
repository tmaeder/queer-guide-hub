import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { runVenuePostalJob, type VenuePostalContext } from './venue-postal-guard.ts'
const geocode:VenuePostalContext={action:'geocode',snapshot:'snapshot',latitude:20.63,longitude:-87.07,country_code:'MX'}
Deno.test('venue hold/refresh/private context never invokes reverse and has no provider result',async()=>{
 for(const context of [
  {action:'hold',snapshot:'centroid',reason:'city_centroid_not_postal_evidence'},
  {action:'hold',snapshot:'private',reason:'geography_review_hold'},
  {action:'hold',snapshot:'no-evidence',reason:'venue_coordinates_without_precise_evidence'},
  {action:'refresh',snapshot:'refresh',latitude:20.63,longitude:-87.07},
 ] satisfies VenuePostalContext[]){
  let calls=0;const result=await runVenuePostalJob({read:()=>Promise.resolve(context),reverse:()=>{throw new Error('external query forbidden')},commit:(snapshot,geo,provider)=>{calls++;assertEquals(snapshot,context.snapshot);assertEquals(geo,null);assertEquals(provider,false);return Promise.resolve({action:context.action,filled:0,extras:0})}})
  assertEquals(result.action,context.action);assertEquals(calls,1)
 }
})
Deno.test('venue exact snapshot is rechecked after reverse and stale/private answers are never copied',async()=>{
 for(const fresh of [{...geocode,snapshot:'changed'},{action:'hold',snapshot:'private',reason:'geography_review_hold'}] satisfies VenuePostalContext[]){
  let reads=0,reverse=0,providerWrites=0;
  await runVenuePostalJob({read:()=>Promise.resolve(reads++===0?geocode:fresh),reverse:()=>{reverse++;return Promise.resolve({state:'Quintana Roo',postcode:'77710',countrycode:'MX'})},commit:(_snapshot,geo,provider)=>{if(provider)providerWrites++;assertEquals(geo,null);assertEquals(provider,false);return Promise.resolve({action:'hold',filled:0,extras:0})}})
  assertEquals(reads,2);assertEquals(reverse,1);assertEquals(providerWrites,0)
 }
})
Deno.test('legitimate unchanged public venue point reaches exact native writer once',async()=>{
 let reads=0,reverse=0,writes=0;
 const geo={state:'Quintana Roo',postcode:'77710',countrycode:'MX'};
 const result=await runVenuePostalJob({read:()=>{reads++;return Promise.resolve(geocode)},reverse:(lat,lng)=>{reverse++;assertEquals([lat,lng],[20.63,-87.07]);return Promise.resolve(geo)},commit:(snapshot,value,provider)=>{writes++;assertEquals(snapshot,'snapshot');assertEquals(value,geo);assertEquals(provider,true);return Promise.resolve({action:'done',filled:1,extras:1})}})
 assertEquals([reads,reverse,writes],[2,1,1]);assertEquals(result,{action:'done',filled:1,extras:1})
})
