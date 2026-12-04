import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { deleteR2Image } from './public-image-r2.ts'
import { r2RemoteUrl } from './r2-mirror-warm.ts'

const origin = 'https://xqeacpakadqfxjxjcewc.supabase.co'
const source = `${origin}/storage/v1/object/public/avatars/user/photo.webp`

Deno.test('legacy account erasure deletes R2 bytes and purges the delivery alias after Supabase cleanup', async () => {
  const keys = ['SUPABASE_URL', 'IMAGE_CDN_ADMIN_SECRET', 'CLOUDFLARE_CACHE_PURGE_TOKEN', 'CLOUDFLARE_ZONE_ID']
  const previous = keys.map(key => Deno.env.get(key))
  keys.forEach((key, i) => Deno.env.set(key, [origin, 'fixture-secret', 'fixture-token', 'fixture-zone'][i]))
  const savedFetch = globalThis.fetch
  const calls: { url: string; init?: RequestInit }[] = []
  let rejectPrefix = false
  globalThis.fetch = ((input, init) => {
    calls.push({ url: String(input), init })
    if (rejectPrefix && String(init?.body).includes('"prefixes"')) return Promise.resolve(new Response(JSON.stringify({ success: false }), { status: 500 }))
    return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }))
  }) as typeof fetch
  try {
    const alias = r2RemoteUrl(source)!
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
    const key = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('')
    await deleteR2Image(alias)
    assertEquals(calls[0].url, `https://img.queer.guide/upload/remote/${key}`)
    assertEquals(calls[0].init?.method, 'DELETE')
    assertEquals(calls.length, 3)
    const files = JSON.parse(String(calls[1].init?.body)).files
    assertEquals(files.includes(alias), true)
    for (const format of ['webp', 'webp-v2']) {
      assertEquals(files.includes(`${alias}?source_format=${format}`), true)
      assertEquals(files.includes(`${alias.replace('img.queer.guide', 'img-origin.queer.guide')}?source_format=${format}`), true)
    }
    assertEquals(files.includes(alias.replace('img.queer.guide', 'img-origin.queer.guide')), true)
    assertEquals(files.includes(`https://img.queer.guide/remote/${key}`), true)
    assertEquals(JSON.parse(String(calls[2].init?.body)).prefixes, [alias.replace('https://', ''), alias.replace('https://img.queer.guide', 'img-origin.queer.guide'), 'img.queer.guide/cdn-cgi/image/'])
    assertEquals(calls.some(call => new URL(call.url).origin === origin), false)
    for (const invalid of [
      r2RemoteUrl('https://foreign.supabase.co/storage/v1/object/public/avatars/photo.webp')!,
      r2RemoteUrl(`${origin}/storage/v1/object/sign/user-photos/private.webp?token=private`)!,
      alias + '?query=invalid',
      'https://foreign.example/remote/' + key,
    ]) await assertRejects(() => deleteR2Image(invalid))
    assertEquals(calls.length, 3, 'Rejected sources must not delete or purge anything')
    rejectPrefix = true
    await assertRejects(() => deleteR2Image(alias), Error, 'legacy cache purge failed')
  } finally {
    globalThis.fetch = savedFetch
    keys.forEach((key, i) => previous[i] === undefined ? Deno.env.delete(key) : Deno.env.set(key, previous[i]!))
  }
})
