import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

Deno.test('performance summary rejects non-admins before invoking service-only aggregation', async () => {
  const previousServe = Object.getOwnPropertyDescriptor(Deno, 'serve')!;
  const previousFetch = globalThis.fetch;
  const previousEnv = new Map(['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','INTERNAL_INVOKE_SECRET'].map(key => [key,Deno.env.get(key)]));
  let handler: (request: Request) => Promise<Response>;
  let admin = false;
  const calls: unknown[] = [];
  try {
    Deno.env.set('SUPABASE_URL','https://fixture.supabase.co');
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY','fixture-service-key');
    Deno.env.delete('INTERNAL_INVOKE_SECRET');
    Object.defineProperty(Deno, 'serve', {
      configurable: true,
      value: (fn: typeof handler) => { handler = fn; return {}; },
    });
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/auth/v1/user')) return Promise.resolve(Response.json({ id:'fixture-user',aud:'authenticated',role:'authenticated' }));
      if (url.includes('/rest/v1/user_roles')) return Promise.resolve(admin ? Response.json({ role:'admin' }) : Response.json({ code:'PGRST116',message:'No role' },{ status:406 }));
      if (url.endsWith('/rpc/web_performance_summary')) {
        calls.push(JSON.parse(String(init?.body)));
        return Promise.resolve(Response.json({ days:7,sampledEvents:0,atLimit:false,rows:[] }));
      }
      throw new Error('Unexpected fixture request');
    }) as typeof fetch;
    await import(new URL('./index.ts',import.meta.url).href);
    Object.defineProperty(Deno, 'serve', previousServe);
    const request = (token?: string, build?: string) => new Request('https://fixture.supabase.co/functions/v1/umami-dashboard', {
      method:'POST', headers:{ 'Content-Type':'application/json',...(token ? { Authorization:`Bearer ${token}` } : {}) },
      body:JSON.stringify({ action:'get_performance_stats',p_days:999999, build }),
    });
    assertEquals((await handler!(request())).status,401);
    assertEquals((await handler!(request('member-token'))).status,403);
    assertEquals(calls,[]);
    admin = true;
    const response = await handler!(request('admin-token'));
    assertEquals(response.status,200);
    assertEquals(await response.json(),{ days:7,sampledEvents:0,atLimit:false,rows:[] });
    const build = 'a'.repeat(40);
    assertEquals((await handler!(request('admin-token', 'abcdef1'))).status,400);
    assertEquals((await handler!(request('admin-token', build))).status,200);
    assertEquals(calls,[{ p_days:7 },{ p_days:7, p_build:build }]);
  } finally {
    Object.defineProperty(Deno, 'serve', previousServe);
    globalThis.fetch = previousFetch;
    for (const [key,value] of previousEnv) { if (value === undefined) Deno.env.delete(key); else Deno.env.set(key,value); }
  }
});
