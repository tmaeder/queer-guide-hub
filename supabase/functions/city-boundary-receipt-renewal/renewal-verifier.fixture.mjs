import {syntheticManifest} from './renewal-test-fixtures.mjs';
import fs from 'node:fs';import assert from 'node:assert/strict';import {verifyPoint,verifyExact,verifyBatch,geometryHit,parseBkgVersion,parsePdokVersion,sourceUrl,BKG_META,PDOK_META} from './renewal-verifier.mjs';
const m=syntheticManifest(JSON.parse(fs.readFileSync(new URL('./manifest.json',import.meta.url),'utf8'))),now=new Date('2026-12-30T08:00:00Z');
function square(r){const x=Number(r.lon),y=Number(r.lat);return [[x-.01,y-.01],[x+.01,y-.01],[x+.01,y+.01],[x-.01,y+.01],[x-.01,y-.01]]}
function payload(r){if(r.country==='CH')return {results:[{attributes:{gde_nr:Number(r.feature.match(/BFS\s+(\d+)/)[1]),jahr:2026,kanton:r.region.slice(3),objektart_lookup:'gemeindegebiet'}}]};let props,id=r.feature.match(/feature\s+([\w.-]+)/)[1];if(r.country==='DE')props={lkz:r.region.slice(3)};else props={identificatie:r.feature.match(/PV\d+/)[0],ligt_in_land_code:'6030'};return {type:'FeatureCollection',numberReturned:1,features:[{id,properties:props,geometry:{type:'Polygon',coordinates:[square(r)]}}]}}
const native=r=>({...r,active:false,hasActor:true,canonical:true,seoIndexable:true,restricted:false}),fake=r=>async()=>({text:JSON.stringify(payload(r)),sha256:'a'.repeat(64)});
let n=0;for(const r of m){assert.equal(verifyPoint(r,payload(r),2026),true,r.name);assert.equal((await verifyExact(r,native(r),r.edition,fake(r),now)).state,'draft_renewal',r.name);n+=2}
const ch=m.find(r=>r.country==='CH'),de=m.find(r=>r.country==='DE'),nl=m.find(r=>r.country==='NL');
for(const [r,p] of [[ch,{results:[]}],[ch,{results:[...payload(ch).results,...payload(ch).results]}],[ch,{results:[{attributes:{...payload(ch).results[0].attributes,jahr:2025}}]}],[de,{...payload(de),numberMatched:2}],[nl,{...payload(nl),links:[{rel:'next'}]}],[de,{...payload(de),features:[{...payload(de).features[0],properties:{lkz:'XX'}}]}],[nl,{...payload(nl),features:[{...payload(nl).features[0],id:'wrong'}]}]]){assert.equal(verifyPoint(r,p,2026),false);n++}
assert.equal(geometryHit([0,0],{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}),'boundary');n++;
assert.equal(geometryHit([.5,.5],{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,1],[0,0]],[[.2,.2],[.8,.2],[.8,.8],[.2,.8],[.2,.2]]]}),'outside');n++;
for(const patch of [{lat:'0'},{decision:'approve'},{actorKind:'system'},{active:true},{restricted:true},{canonical:false},{nativeEvidence:'other'},{caseFingerprint:'other'},{decisionId:0}]){assert.equal((await verifyExact(ch,{...native(ch),...patch},ch.edition,fake(ch),now)).state,'hold');n++}
assert.equal((await verifyExact(ch,native(ch),'2027',fake(ch),now)).state,'review_required');n++;
assert.equal((await verifyExact(ch,native(ch),null,fake(ch),now)).state,'hold');n++;
assert.equal((await verifyExact(ch,native(ch),ch.edition,async()=>{throw Error('offline')},now)).state,'invalidate');n++;
assert.equal(parseBkgVersion('<p>Aktualitätsstand: 01.01.2026</p><p>Änderung vom 03.12.2026</p>'),'2026-01-01@2026-12-03');n++;
assert.equal(parsePdokVersion({id:'provinciegebied',updated:'2026-01-28T15:21:41Z'}),'2026@2026-01-28T15:21:41Z');n++;
assert.throws(()=>parsePdokVersion({id:'provinciegebied'}));n++;
assert.throws(()=>sourceUrl({...ch,cityId:'00000000-0000-0000-0000-000000000000'},2026));n++;
const valid=await verifyBatch(m,m.map(native),async(url)=>{if(url===BKG_META)return {text:'Aktualitätsstand: 01.01.2026 Änderung vom 03.12.2026'};if(url===PDOK_META)return {text:JSON.stringify({id:'provinciegebied',updated:'2026-01-28T15:21:41Z'})};const r=m.find(r=>sourceUrl(r,2026)===url);return fake(r)()},now);assert.equal(valid.out.filter(r=>r.state==='draft_renewal').length,25);n++;
console.log('PASS',n,'local read-only authoritative renewal fixture tests');
