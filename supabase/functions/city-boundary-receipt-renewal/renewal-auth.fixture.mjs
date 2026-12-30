import assert from 'node:assert/strict';import {isLegacyAnonGatewayHeader,rejectUnlessAuthorized} from './renewal-auth.mjs';
const now=Date.parse('2026-12-30T08:00:00Z');
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const h={alg:'HS256',typ:'JWT'},p={role:'anon',iss:'supabase',ref:'xqeacpakadqfxjxjcewc',exp:Math.floor(now/1000)+3600};
const token=(claims=p,header=h)=>'Bearer '+enc(header)+'.'+enc(claims)+'.synthetic-signature-NOT-A-REAL-JWT';
const secret=req=>req.headers.get('x-internal-secret')==='synthetic-test-only';
const req=(authorization=token(),s='synthetic-test-only',body='{}',method='POST')=>new Request('https://example.invalid/renewal',{method,headers:{...(authorization?{authorization}:{}),...(s?{'x-internal-secret':s}:{})},...(method==='POST'?{body}:{})});
let n=0;
for(const bad of [null,'', 'Bearer wrong',token({...p,role:'service_role'}),token({...p,role:'authenticated'}),token({...p,ref:'other'}),token({...p,iss:'other'}),token({...p,exp:0}),token({...p,exp:'9999999999'}),token(p,{alg:'none'}),token(p,{alg:'RS256'}),'Bearer '+ 'x'.repeat(9000)]){assert.equal(isLegacyAnonGatewayHeader(bad,now),false);n++}
assert.equal(isLegacyAnonGatewayHeader(token(),now),true);n++;
assert.equal(await rejectUnlessAuthorized(req(),secret,now),null);n++;
for(const bad of [req(null),req(token(),null),req(token(),'wrong'),req(token({...p,role:'service_role'})),req(token(),undefined,'{}','GET')]){assert.equal((await rejectUnlessAuthorized(bad,secret,now)).status,403);n++}
for(const body of ['not json','null','[]','{"city":"other"}','{"force":true}']){assert.equal((await rejectUnlessAuthorized(req(token(),undefined,body),secret,now)).status,400);n++}
console.log('PASS',n,'local strict dual-layer handler claim/secret/scope controls (synthetic header, platform signature verification remains mandatory; no live JWT or secret)');
