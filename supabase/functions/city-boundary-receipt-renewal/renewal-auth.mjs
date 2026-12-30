// Default platform JWT verification remains enabled. This parser is only a
// restrictive claim check AFTER gateway signature verification, never an auth substitute.
// A separately validated server-held internal secret is mandatory.
const PROJECT_REF='xqeacpakadqfxjxjcewc';
function decodeJson(segment){const s=segment.replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0))))}
export function isLegacyAnonGatewayHeader(value,now=Date.now()){
 if(typeof value!=='string'||value.length>8192)return false;
 const m=value.match(/^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);if(!m)return false;
 try{const h=decodeJson(m[1]),p=decodeJson(m[2]);return h?.alg==='HS256'&&p?.role==='anon'&&p?.iss==='supabase'&&p?.ref===PROJECT_REF&&Number.isFinite(p?.exp)&&p.exp>Math.floor(now/1000)}catch{return false}
}
export async function rejectUnlessAuthorized(req,hasSecret,now=Date.now()){
 if(req.method!=='POST'||!isLegacyAnonGatewayHeader(req.headers.get('authorization'),now)||!hasSecret(req))return Response.json({error:'Unauthorized'},{status:403});
 let body;try{body=await req.json()}catch{return Response.json({error:'Invalid body'},{status:400})}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==0)return Response.json({error:'Invalid scope'},{status:400});
 return null;
}
