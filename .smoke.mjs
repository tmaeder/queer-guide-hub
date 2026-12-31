import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const key = readFileSync('src/integrations/supabase/client.ts','utf8').match(/["'](eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)["']/)[1];
const url = 'https://xqeacpakadqfxjxjcewc.supabase.co';
const pages = ['/venues','/venues/pan-sauna-1','/organizations','/organizations/the-stonewall-project-location-547fd830-01a2-4f74-a106-e8e567540af8','/hotels','/hotels/desire-pearl-resort-spa-14b58a','/events','/events/cafe-con-leche-thursdays-6','/city/berlin'];
async function run(label, session, extra = []) {
  const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  if (session) await p.addInitScript(([k, v]) => localStorage.setItem(k, v), ['sb-xqeacpakadqfxjxjcewc-auth-token', JSON.stringify(session)]);
  const bad = []; p.on('response', async r => { if (r.url().includes('/rest/v1/') && r.status() >= 400) bad.push(r.status()+' '+decodeURIComponent(r.url().replace(url,'')).slice(0,900)+' => '+(await r.text().catch(()=>'')).slice(0,300)); });
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0,150)));
  for (const path of [...pages, ...extra]) {
    await p.goto('https://queer.guide' + path, { waitUntil: 'domcontentloaded' });
    const ok = await p.waitForFunction(() => document.querySelector('#root')?.children.length > 0 && document.querySelector('h1'), null, { timeout: 30000 }).then(() => true, () => false);
    await p.waitForTimeout(2500);
    const h1 = await p.locator('h1').first().innerText().catch(() => '');
    const mail = await p.locator('a[href^="mailto:"]').count();
    console.log(label, path.slice(0,60).padEnd(60), ok ? 'ok ' : 'FAIL', 'mailto='+mail, JSON.stringify(h1.slice(0,40)));
  }
  console.log(label, 'REST >=400:', [...new Set(bad)].slice(0,10)); console.log(label, 'pageerrors:', errs.slice(0,5));
  return { b, p };
}
await (await run('anon', null)).b.close();
const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'claude-test@queer.guide', password: process.env.PW }) });
const body = await r.json(); const session = { ...body, expires_at: Math.floor(Date.now()/1000) + (body.expires_in ?? 3600) };
const { b, p } = await run('admin', session, ['/admin/content/venues','/admin/content/hotels','/admin/content/organizations']);
await b.close();
