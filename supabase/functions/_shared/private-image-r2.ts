import { getServiceClient } from './supabase-client.ts'

const CDN = 'https://img.queer.guide'
export interface PrivateImageRecord { id: string; bucket_id: string; name: string; owner_id: string; content_type: string }
const keyFor = (row: PrivateImageRecord) => `${row.bucket_id}/${row.id}`

export async function privateImageRequest(row: PrivateImageRecord, method: string, bytes?: Uint8Array): Promise<Response> {
  const secret = Deno.env.get('IMAGE_CDN_ADMIN_SECRET')
  if (!secret) throw new Error('Private image delivery not configured')
  const response = await fetch(`${CDN}/private-upload/${keyFor(row)}`, {
    method,
    headers: { 'X-Admin-Secret': secret, ...(bytes ? { 'Content-Type': row.content_type, 'Content-Length': String(bytes.byteLength) } : {}) },
    body: bytes ? new Uint8Array(bytes).buffer : undefined,
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) { await response.body?.cancel(); throw new Error(`Private R2 request failed: ${response.status}`) }
  return response
}

export async function uploadPrivateImage(bucket: string, name: string, ownerId: string, bytes: Uint8Array, contentType: string): Promise<PrivateImageRecord> {
  const db = getServiceClient()
  const { data: row, error } = await db.from('private_images_r2').insert({ bucket_id: bucket, name, owner_id: ownerId, content_type: contentType }).select().single()
  if (error) throw error
  try {
    const result = await privateImageRequest(row, 'PUT', bytes)
    await result.body?.cancel()
    return row
  } catch (error) {
    // A timed-out PUT may still have completed. Retain its registry if cleanup fails.
    await deletePrivateImage(row, false)
    throw error
  }
}

export async function deletePrivateImage(row: PrivateImageRecord, removeBackup = true): Promise<void> {
  const result = await privateImageRequest(row, 'DELETE')
  await result.body?.cancel()
  const db = getServiceClient()
  // Remove retained migration backups alongside their active R2 copy.
  if (removeBackup) {
    const { error: backupError } = await db.storage.from(row.bucket_id).remove([row.name])
    if (backupError) throw backupError
  }
  const { error } = await db.from('private_images_r2').delete().eq('id', row.id)
  if (error) throw error
}

export async function signPrivateImage(row: PrivateImageRecord, expiresIn = 3600, preview = false): Promise<string> {
  const secret = Deno.env.get('IMAGE_CDN_ADMIN_SECRET')
  if (!secret) throw new Error('Private image delivery not configured')
  const expires = Math.floor(Date.now() / 1000) + Math.max(1, Math.min(preview ? 120 : 3600, Math.trunc(expiresIn)))
  const key = keyFor(row)
  const hmac = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const purpose = preview ? 'private-image-preview' : 'private-image'
  const signature = await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(`${purpose}\n${key}\n${expires}`))
  const hex = [...new Uint8Array(signature)].map(v => v.toString(16).padStart(2, '0')).join('')
  return `${CDN}/private/${key}?expires=${expires}&signature=${hex}${preview ? "&preview=1" : ""}`
}

export async function purgeUserPrivateImages(userId: string): Promise<void> {
  for (;;) {
    const { data, error } = await getServiceClient().from('private_images_r2').select('*').eq('owner_id', userId).limit(100)
    if (error) throw error
    if (!data?.length) return
    for (const row of data) await deletePrivateImage(row)
  }
}
