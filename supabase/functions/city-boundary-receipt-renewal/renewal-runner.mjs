import {checkProviderVersion,verifyExact} from './renewal-verifier.mjs';
const TIMEOUT_MS=105000;
export async function runRenewal(deps,manifest,now=new Date()){
 if(manifest.length!==25||new Set(manifest.map(x=>x.cityId)).size!==25)throw Error('exact allowlist required');
 if(!await deps.claim(now))return {state:'already_claimed'};
 const start=Date.now(),guard=()=>Date.now()-start<TIMEOUT_MS;
 let summary={renewed:0,invalidated:0,held:0,sourceUnavailable:0};
 try{
 const snapshots=await deps.read(manifest.map(r=>r.cityId));
 for(const country of ['CH','DE','NL']){
   const rows=manifest.filter(r=>r.country===country),provider=rows[0].provider;
   let version=null;try{if(guard())version=await checkProviderVersion(country,deps.fetcher,now)}catch{}
   const outcomes=new Array(rows.length);let next=0;
   await Promise.all(Array.from({length:Math.min(4,rows.length)},async()=>{for(;;){const i=next++;if(i>=rows.length)return;const r=rows[i],n=snapshots.find(x=>x.cityId===r.cityId);
     if(!guard()||!version){outcomes[i]={state:'invalidate',reason:'official_source_unavailable',r};continue}
     if(!n||n.country!==r.country||n.region!==r.region||String(n.lat)!==String(r.lat)||String(n.lon)!==String(r.lon)||(!n.nativeEvidence||n.nativeEvidence!==n.receiptEvidence)||n.canonical!==true||n.seoIndexable!==true||n.active!==false||n.hasActor!==true||n.actorKind!=='staff'||n.decision!=='reject'){
       outcomes[i]={state:'hold',reason:'native_binding_changed',r};continue}
     // New official edition demands actual newer staff adjudication after observed version.
     const newEdition=n.receiptEdition!==version;
     const laterStaff=n.caseId!==n.receiptCaseId&&n.latestObservedEdition===version&&n.firstObservedAt&&Date.parse(n.decisionAt)>Date.parse(n.firstObservedAt);
     if(newEdition&&!laterStaff){outcomes[i]={state:'review_required',reason:'official_edition_changed',r};continue}
     const bound={...r,edition:version,caseId:n.caseId,nativeId:n.nativeId,caseFingerprint:n.caseFingerprint,decisionId:n.decisionId,nativeEvidence:n.nativeEvidence};
     const result=await verifyExact(bound,n,version,async url=>{if(!guard())throw Error('deadline');return deps.fetcher(url)},now);
     outcomes[i]={...result,r:bound};
   }}));
   // CH explicit year is validated only by a successful exact point response;
   // DE/NL edition observation independent of point, but individual failed points invalidated.
   const verified=Boolean(version)&&(country!=='CH'||outcomes.some(o=>o.state==='draft_renewal'));
   const result=await deps.commit({provider,country,edition:version,verified,outcomes,checkedAt:now.toISOString(),validUntil:new Date(now.getTime()+23.5*3600000).toISOString()});
   summary.renewed+=result.renewed;summary.invalidated+=result.invalidated;summary.held+=result.held;summary.sourceUnavailable+=verified?0:1;
 }
 await deps.finish('completed',summary);return {state:'completed',...summary};
 }catch(e){await deps.finish('failed',summary).catch(()=>{});throw e;}
}
