import { getServiceClient } from './supabase-client.ts'

const CDN = 'https://img.queer.guide'
const ORIGIN = 'https://img-origin.queer.guide'

export async function deleteR2Image(url: string, aliases: string[] = []): Promise<void> {
  let parsed = new URL(url)
  if (parsed.origin === CDN && !parsed.search && !parsed.hash && /^\/r\/[A-Za-z0-9_-]+$/.test(parsed.pathname)) {
    const token = parsed.pathname.slice(3).replace(/-/g, '+').replace(/_/g, '/')
    const source = new URL(new TextDecoder().decode(Uint8Array.from(atob(token + '='.repeat((4 - token.length % 4) % 4)), c => c.charCodeAt(0))))
    if (source.origin !== new URL(Deno.env.get('SUPABASE_URL')!).origin || !source.pathname.startsWith('/storage/v1/object/public/')) throw new Error('Invalid legacy image source')
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source.href))
    const key = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('')
    aliases = [...aliases, parsed.href]
    parsed = new URL(`${CDN}/remote/${key}`)
    url = parsed.href
  }
  if (parsed.origin !== CDN || parsed.search || parsed.hash || !/^\/(?:[a-z0-9_-]+\/[a-f0-9]+\.[a-z0-9]+|remote\/[a-f0-9]{64})$/.test(parsed.pathname)) {
    throw new Error('Invalid R2 image URL')
  }
  const secret = Deno.env.get('IMAGE_CDN_ADMIN_SECRET')
  const token = Deno.env.get('CLOUDFLARE_CACHE_PURGE_TOKEN') || Deno.env.get('CLOUDFLARE_API_TOKEN')
  const zone = Deno.env.get('CLOUDFLARE_ZONE_ID')
  if (!secret || !token || !zone) throw new Error('R2 deletion and cache purge not configured')
  const result = await fetch(`${CDN}/upload${parsed.pathname}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Secret': secret },
    signal: AbortSignal.timeout(15_000),
  })
  if (!result.ok) throw new Error(`R2 deletion failed: ${result.status}`)
  await result.body?.cancel()
  await purgeR2ImageCache([url, `${CDN}/thumb${parsed.pathname}`, ...aliases])
}

export async function purgeR2ImageCache(files: string[]): Promise<void> {
  const token = Deno.env.get('CLOUDFLARE_CACHE_PURGE_TOKEN') || Deno.env.get('CLOUDFLARE_API_TOKEN')
  const zone = Deno.env.get('CLOUDFLARE_ZONE_ID')
  if (!token || !zone) throw new Error('Cloudflare cache purge not configured')
  // Resizer source cache keys include format negotiation queries.
  files = [...new Set(files.flatMap(file => /^https:\/\/img\.queer\.guide\/r\/[A-Za-z0-9_-]+$/.test(file)
    ? [file, `${file}?source_format=webp`, `${file}?source_format=webp-v2`] : [file]))]
  const purged = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: [...new Set(files.flatMap((file) => file.startsWith(`${CDN}/`) ? [file, file.replace(CDN, ORIGIN)] : [file]))] }),
    signal: AbortSignal.timeout(15_000),
  })
  const status = await purged.json()
  if (!purged.ok || status.success !== true) throw new Error(`Cloudflare cache purge failed: ${purged.status}`)
  // Legacy Worker sources retain transformed variants after source purges.
  // Evict the URL-resizer cache during legacy deletion; originals stay cached.
  const legacyPrefixes = [...new Set(files.filter(file => /^https:\/\/img\.queer\.guide\/r\/[A-Za-z0-9_-]+$/.test(file))
    .flatMap(file => [file, file.replace(CDN, ORIGIN)]).map(file => file.replace(/^https:\/\//, '')))]
  if (legacyPrefixes.length) {
    const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [...legacyPrefixes, 'img.queer.guide/cdn-cgi/image/'] }),
      signal: AbortSignal.timeout(15_000),
    })
    const result = await response.json()
    if (!response.ok || result.success !== true) throw new Error(`Cloudflare legacy cache purge failed: ${response.status}`)
  }
}

export async function purgeUserR2Images(userId: string, storageObjects: { bucket_id: string; name: string }[] = []): Promise<void> {
  const db = getServiceClient()
  for (;;) {
    const { data, error } = await db.from('public_image_uploads_r2').select('url').eq('owner_id', userId).limit(100)
    if (error) throw error
    if (!data?.length) break
    for (const image of data) {
      await deleteR2Image(image.url)
      const { error: deleteError } = await db.from('public_image_uploads_r2').delete().eq('url', image.url).eq('owner_id', userId)
      if (deleteError) throw deleteError
    }
  }
  // Existing public Supabase objects may have a deterministic pull-through copy.
  const base = Deno.env.get('SUPABASE_URL') || 'https://xqeacpakadqfxjxjcewc.supabase.co'
  for (const object of storageObjects) {
    const path = object.name.split('/').map(encodeURIComponent).join('/')
    const source = `${base}/storage/v1/object/public/${object.bucket_id}/${path}`
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
    const key = [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, '0')).join('')
    const alias = `${CDN}/r/${btoa(source).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
    await deleteR2Image(`${CDN}/remote/${key}`, [alias])
  }
}
