import {hasInternalSecret} from '../_shared/supabase-client.ts';
import {rejectUnlessAuthorized} from './renewal-auth.mjs';
import {runRenewal} from './renewal-runner.mjs';
import {connectRenewal,renewalDeps} from './renewal-store.mjs';
import manifest from './manifest.json' with {type:'json'};
// Platform default JWT verification remains enabled; no config override.
Deno.serve(async (req)=>{
 const rejection=await rejectUnlessAuthorized(req,hasInternalSecret);
 if(rejection)return rejection;
 const db=connectRenewal();
 try{return Response.json(await runRenewal(renewalDeps(db),manifest))}
 catch{return Response.json({error:'Boundary renewal failed'},{status:500})}
 finally{await db.end({timeout:5})}
});
