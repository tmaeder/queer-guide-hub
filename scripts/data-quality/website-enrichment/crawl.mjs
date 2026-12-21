import { lookup } from 'node:dns/promises';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import robotsParser from 'robots-parser';
import { extractWebsite, siteHost } from './extract.mjs';

const agent = 'QueerGuideEnrichment';
const denied = new BlockList();
for (const [base, bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3],
]) denied.addSubnet(base,bits);
const ipv6Global = new BlockList();
ipv6Global.addSubnet('2000::', 3, 'ipv6');
for (const [base,bits] of [['2001::',23],['2001:db8::',32],['2002::',16]]) denied.addSubnet(base,bits,'ipv6');

function publicUrl(url) {
  if (url.username || url.password) throw new Error('unsafe');
  if (!/^https?:$/.test(url.protocol) || url.port ||
      isIP(url.hostname.replace(/^\[|\]$/g,'')) || !url.hostname.includes('.') ||
      /(?:^|\.)(?:localhost|local|internal|onion)$/i.test(url.hostname)) throw new Error('unsafe');
}

async function getPinned(url) {
  publicUrl(url);
  const answers = await lookup(url.hostname,{all:true});
  if (!answers.length || answers.some(({address,family}) => family===4
    ? denied.check(address)
    : !ipv6Global.check(address,'ipv6') || denied.check(address,'ipv6'))) throw new Error('unsafe');
  const ip = answers.find(answer => answer.family===4) ?? answers[0];
  return new Promise((resolve,reject) => {
    const send = url.protocol==='https:' ? https : http;
    const req = send(url,{
      agent:false,
      family:ip.family,
      lookup: (_host,_options,callback) => callback(null,ip.address,ip.family),
      signal:AbortSignal.timeout(8000),
      headers:{'User-Agent':agent+'/1.0 (+https://queer.guide/about)','Accept-Encoding':'identity'},
    }, res => {
      const status = res.statusCode ?? 500;
      const headers = res.headers;
      if (status<200 || status>=300) {
        res.destroy(); resolve({status,headers,body:''}); return;
      }
      if (headers['content-encoding'] && headers['content-encoding']!=='identity') {
        res.destroy(); reject(new Error('unsupported_encoding')); return;
      }
      let size=0;
      const chunks=[];
      res.on('data',chunk => {
        size+=chunk.length;
        if (size>512*1024) { res.destroy(); reject(new Error('page_too_large')); }
        else chunks.push(chunk);
      });
      res.on('end',() => resolve({status,headers,body:Buffer.concat(chunks).toString('utf8')}));
      res.on('error',reject);
    });
    req.on('error',reject);
    req.end();
  });
}

export async function crawlWebsite(raw, { maxContactPages=3, request=getPinned, wait=delay }={}) {
  const home = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  publicUrl(home);
  const originHost = siteHost(home);
  const policies = new Map();
  let requests=0;
  const get = async (url, ms=1100) => {
    publicUrl(url);
    if (siteHost(url)!==originHost) throw new Error('off_site');
    if (requests++>0) await wait(ms);
    const response = await request(url);
    if ([401,403,429].includes(response.status) || response.headers['cf-mitigated']==='challenge') throw new Error('blocked');
    return response;
  };
  async function load(url, redirects=0) {
    const robotsUrl=new URL('/robots.txt',url);
    if (!policies.has(url.origin)) {
      const robots=await get(robotsUrl);
      if ([404,410].includes(robots.status)) policies.set(url.origin,null);
      else if (robots.status===200) policies.set(url.origin,robotsParser(robotsUrl.href,robots.body));
      else throw new Error('blocked');
    }
    const policy=policies.get(url.origin);
    if (policy && policy.isAllowed(url.href,agent)!==true) throw new Error('blocked');
    const crawlDelay=Math.max(1100,(policy?.getCrawlDelay(agent) ?? 0)*1000);
    if (crawlDelay>10000) throw new Error('blocked');
    const response=await get(url,crawlDelay);
    if (response.status>=300 && response.status<400 && response.headers.location && redirects<2) {
      const next=new URL(response.headers.location,url);
      if (siteHost(next)!==originHost || (url.protocol==='https:' && next.protocol!=='https:')) throw new Error('off_site');
      if (/\/(?:log-?in|sign-?in)(?:\/|$)/i.test(next.pathname)) throw new Error('blocked');
      return load(next,redirects+1);
    }
    if (response.status!==200 || !String(response.headers['content-type'] ?? '').includes('html')) return null;
    return extractWebsite(response.body,url.href);
  }

  const first=await load(home);
  if (!first) return {status:'unavailable',suggestions:[]};
  const suggestions=[...first.suggestions];
  for (const url of first.contacts.filter(value => value!==home.href).slice(0,maxContactPages)) {
    try {
      const page=await load(new URL(url));
      if (page) suggestions.push(...page.suggestions);
    } catch (error) {
      if (error instanceof Error && error.message==='blocked') return {status:'blocked',suggestions};
    }
  }
  return {status:'checked',suggestions};
}
