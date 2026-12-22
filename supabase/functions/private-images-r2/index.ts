import { getServiceClient, getUserClient, corsResponse, errorResponse, jsonResponse } from '../_shared/supabase-client.ts'
import { uploadPrivateImage, signPrivateImage, deletePrivateImage } from '../_shared/private-image-r2.ts'

const MAX_BODY = 36 * 1024 * 1024
async function boundedJson(req: Request) {
  if (!req.body) throw new Error('missing_body')
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY) { await reader.cancel(); throw new Error('body_too_large') }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return JSON.parse(new TextDecoder().decode(bytes))
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  if (req.method !== 'POST') return errorResponse('POST only', 405, req)
  const authorization = req.headers.get('Authorization') || ''
  const service = getServiceClient()
  const { data: { user } } = await service.auth.getUser(authorization.replace(/^Bearer\s+/i, ''))
  if (!user) return errorResponse('auth_required', 401, req)
  const client = getUserClient(req)
  const json = (data: unknown) => {
    const response = jsonResponse(data, 200, req)
    response.headers.set('Cache-Control', 'no-store')
    return response
  }
  try {
    const body = await boundedJson(req)
    const { action, bucket, path } = body
    if (!['upload', 'sign', 'delete'].includes(action) || typeof bucket !== 'string' || typeof path !== 'string' || !path || path.length > 1024 || path.startsWith('/') || path.includes('..') || Array.from(path).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return errorResponse('invalid_request', 400, req)
    const { data: allowed, error: accessError } = await client.rpc('can_access_private_image', { p_bucket: bucket, p_name: path, p_action: action === 'sign' ? 'read' : action })
    if (accessError) throw accessError
    if (allowed !== true) return errorResponse('forbidden', 403, req)
    if (action === 'upload') {
      // application/octet-stream: an end-to-end encrypted chat photo (src/lib/e2ee); opaque bytes.
      const match = typeof body.dataUrl === 'string' && body.dataUrl.match(/^data:(image\/(?:jpeg|png|webp|gif|avif|heic|heif|svg\+xml)|application\/octet-stream);base64,([A-Za-z0-9+/=]+)$/)
      if (!match) return errorResponse('invalid_image', 400, req)
      const raw = atob(match[2])
      if (!raw.length || raw.length > 25 * 1024 * 1024) return errorResponse('image_too_large', 413, req)
      const bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
      const row = await uploadPrivateImage(bucket, path, user.id, bytes, match[1])
      return json({ path: row.name, url: await signPrivateImage(row) })
    }
    const { data: row, error } = await service.from('private_images_r2').select('*').eq('bucket_id', bucket).eq('name', path).maybeSingle()
    if (error) throw error
    if (!row) return errorResponse('not_found', 404, req)
    if (action === 'delete') {
      await deletePrivateImage(row)
      return json({ success: true })
    }
    const expiresIn = typeof body.expiresIn === 'number' && Number.isFinite(body.expiresIn) ? body.expiresIn : 3600
    let viewerPreview = false
    if (bucket === 'user-photos' && row.owner_id !== user.id) {
      // Chat attachments share the bucket. Preserve opaque encrypted bytes unless an object
      // is also used as a gallery photo, in which case protect the gallery original.
      const { data: galleryPhoto, error: galleryError } = await service.from('user_photos')
        .select('id').eq('storage_path', path).limit(1).maybeSingle()
      if (galleryError) throw galleryError
      viewerPreview = Boolean(galleryPhoto) || path.split('/')[1] !== 'chat-media'
    }
    return json({ url: await signPrivateImage(row, expiresIn, viewerPreview) })
  } catch (error) {
    console.error('private-images-r2 failed', error)
    return errorResponse(error instanceof Error && error.message === 'body_too_large' ? 'body_too_large' : 'private_image_failed', error instanceof Error && error.message === 'body_too_large' ? 413 : 500, req)
  }
})
