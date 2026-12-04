import { uploadPrivateImage, deletePrivateImage, privateImageRequest, type PrivateImageRecord } from '../_shared/private-image-r2.ts'
import { mirrorImageToR2 } from '../_shared/logo-mirror.ts'
// dam-relocate-asset — change a cms_media asset's access tier AND move its bytes to the
// bucket/prefix that enforces that tier, atomically. Runs with the service role because
// storage RLS blocks admins from deleting root-level cms-media objects (delete policy keys
// on foldername[1] = uid), and dam-private tier prefixes ('partner/'|'internal/') drive the
// read policy — so a public↔private flip OR a partner↔internal flip must physically relocate.
//
// POST { id: uuid, access_level: 'public'|'partner'|'internal', brand_category?: string|null }
// Admin-gated. Idempotent: if the target location already matches, only the row is patched.
import { getCorsHeaders, getServiceClient, requireAdmin, jsonResponse, errorResponse } from '../_shared/supabase-client.ts'
import { deleteR2Image, purgeR2ImageCache } from '../_shared/public-image-r2.ts'

const PUBLIC_BUCKET = 'cms-media'
const PRIVATE_BUCKET = 'dam-private'
const TIERS = ['public', 'partner', 'internal']

function bucketForTier(access: string): string {
  return access === 'public' ? PUBLIC_BUCKET : PRIVATE_BUCKET
}

function basename(path: string): string {
  const i = path.lastIndexOf('/')
  return i === -1 ? path : path.slice(i + 1)
}

function keyForTier(access: string, filename: string): string {
  return access === 'public' ? filename : `${access}/${filename}`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: getCorsHeaders(req) })
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req)

  const supabase = getServiceClient()
  const auth = await requireAdmin(req, supabase)
  if (auth instanceof Response) return auth

  try {
    const body = await req.json().catch(() => ({}))
    const id: string | undefined = body?.id
    const access: string | undefined = body?.access_level
    const hasBrand = Object.prototype.hasOwnProperty.call(body, 'brand_category')
    const brandCategory: string | null = body?.brand_category ?? null

    if (!id || !access || !TIERS.includes(access)) {
      return errorResponse('id and a valid access_level (public|partner|internal) are required', 400, req)
    }

    const { data: row, error: loadErr } = await supabase
      .from('cms_media')
      .select('id, storage_bucket, storage_path, mime_type, source_url')
      .eq('id', id)
      .maybeSingle()
    if (loadErr) return errorResponse(`Load failed: ${loadErr.message}`, 500, req)
    if (!row) return errorResponse('Asset not found', 404, req)

    const patch: Record<string, unknown> = { access_level: access }
    if (hasBrand) patch.brand_category = brandCategory

    if (row.mime_type?.startsWith('image/')) {
      const currentBucket = row.storage_bucket || PUBLIC_BUCKET
      const targetBucket = bucketForTier(access)
      const currentPath = row.storage_path as string | null
      const targetPath = keyForTier(access, currentPath ? basename(currentPath) : `${id}-${basename(new URL(row.source_url || 'https://img.queer.guide/image').pathname)}`)
      if (!(currentBucket === 'r2' && access === 'public') && (currentBucket !== targetBucket || currentPath !== targetPath)) {
        const { data: privateSource, error: privateError } = currentPath
          ? await supabase.from('private_images_r2').select('*').eq('bucket_id', currentBucket).eq('name', currentPath).maybeSingle()
          : { data: null, error: null }
        if (privateError) throw privateError
        const { data: publicOwner, error: ownerError } = currentBucket === 'r2'
          ? await supabase.from('public_image_uploads_r2').select('owner_id').eq('url', row.source_url).maybeSingle()
          : { data: null, error: null }
        if (ownerError) throw ownerError
        const owner = privateSource?.owner_id || publicOwner?.owner_id || auth.originalActorId || auth.userId
        if (!/^[a-f0-9-]{36}$/i.test(owner)) return errorResponse('Image owner required', 400, req)
        let bytes: Uint8Array
        if (currentBucket === 'r2') {
          const source = new URL(row.source_url || '')
          if (source.origin !== 'https://img.queer.guide' || source.search || source.hash) return errorResponse('Invalid R2 source', 400, req)
          try { await purgeR2ImageCache([source.href]) } catch {
            return errorResponse('Cloudflare cache purge unavailable; access unchanged', 503, req)
          }
          const response = await fetch(source.href, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
          if (!response.ok) return errorResponse('Image download failed', 502, req)
          bytes = new Uint8Array(await response.arrayBuffer())
        } else if (privateSource) {
          const response = await privateImageRequest(privateSource, 'GET')
          bytes = new Uint8Array(await response.arrayBuffer())
        } else {
          const downloaded = await supabase.storage.from(currentBucket).download(currentPath!)
          if (downloaded.error || !downloaded.data) return errorResponse('Image download failed', 502, req)
          bytes = new Uint8Array(await downloaded.data.arrayBuffer())
        }
        let uploadedPrivate: PrivateImageRecord | null = null
        let uploadedPublic: string | null = null
        if (access === 'public') {
          uploadedPublic = await mirrorImageToR2(bytes, row.mime_type, `cms-media-${owner}-${crypto.randomUUID()}`)
          if (!uploadedPublic) return errorResponse('Image upload failed', 502, req)
          const { error } = await supabase.from('public_image_uploads_r2').insert({ url: uploadedPublic, owner_id: owner })
          if (error) { await deleteR2Image(uploadedPublic); throw error }
          patch.storage_bucket = 'r2'
          patch.storage_path = null
          patch.source_url = uploadedPublic
        } else {
          uploadedPrivate = await uploadPrivateImage(PRIVATE_BUCKET, targetPath, owner, bytes, row.mime_type)
          patch.storage_bucket = PRIVATE_BUCKET
          patch.storage_path = targetPath
          patch.source_url = null
        }
        try {
          if (currentBucket === 'r2') {
            await deleteR2Image(row.source_url!)
            const { error } = await supabase.from('public_image_uploads_r2').delete().eq('url', row.source_url)
            if (error) throw error
          } else if (privateSource) {
            await deletePrivateImage(privateSource)
          } else {
            const { error } = await supabase.storage.from(currentBucket).remove([currentPath!])
            if (error) throw error
          }
        } catch (error) {
          if (uploadedPrivate) await deletePrivateImage(uploadedPrivate)
          if (uploadedPublic) {
            await deleteR2Image(uploadedPublic)
            await supabase.from('public_image_uploads_r2').delete().eq('url', uploadedPublic)
          }
          throw error
        }
      }
    } else if (row.storage_bucket === 'r2' && access !== 'public') {
      const source = new URL(row.source_url || '')
      if (source.origin !== 'https://img.queer.guide' || source.search || source.hash) {
        return errorResponse('Invalid R2 source', 400, req)
      }
      try {
        await purgeR2ImageCache([source.href])
      } catch (error) {
        console.error('dam-relocate: cache purge preflight failed', error)
        return errorResponse('Cloudflare cache purge unavailable; access unchanged', 503, req)
      }
      const targetPath = keyForTier(access, `${id}-${basename(source.pathname)}`)
      const response = await fetch(source.href, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
      if (!response.ok) return errorResponse(`R2 download failed: ${response.status}`, 502, req)
      const bytes = await response.arrayBuffer()
      const { error: uploadError } = await supabase.storage.from(PRIVATE_BUCKET).upload(targetPath, bytes, {
        contentType: row.mime_type || 'application/octet-stream',
        upsert: true,
      })
      if (uploadError) return errorResponse(`Upload failed: ${uploadError.message}`, 500, req)
      // Do not report a private tier while the public origin still serves the bytes.
      await deleteR2Image(source.href)
      patch.storage_bucket = PRIVATE_BUCKET
      patch.storage_path = targetPath
      patch.source_url = null
      const { error: ownershipError } = await supabase.from('public_image_uploads_r2').delete().eq('url', source.href)
      if (ownershipError) console.error('dam-relocate: stale ownership record', ownershipError)
    // Rows with no stored bytes (external/URL-only) just get the metadata patch.
    } else if (row.storage_path) {
      const curBucket = row.storage_bucket || PUBLIC_BUCKET
      const curPath = row.storage_path as string
      const tgtBucket = bucketForTier(access)
      const tgtKey = keyForTier(access, basename(curPath))

      if (tgtBucket !== curBucket || tgtKey !== curPath) {
        if (tgtBucket === curBucket) {
          // Same bucket (partner↔internal re-key): a native move is atomic and cheap.
          const { error } = await supabase.storage.from(curBucket).move(curPath, tgtKey)
          if (error) return errorResponse(`Move failed: ${error.message}`, 500, req)
        } else {
          // Cross-bucket (public↔private): download → upload → remove original.
          const dl = await supabase.storage.from(curBucket).download(curPath)
          if (dl.error || !dl.data) return errorResponse(`Download failed: ${dl.error?.message ?? 'no data'}`, 500, req)
          const up = await supabase.storage.from(tgtBucket).upload(tgtKey, dl.data, {
            contentType: (row.mime_type as string) || 'application/octet-stream',
            upsert: true,
          })
          if (up.error) return errorResponse(`Upload failed: ${up.error.message}`, 500, req)
          const rm = await supabase.storage.from(curBucket).remove([curPath])
          if (rm.error) {
            // Bytes are safely in the target; the stale source is a leak, not a data-loss.
            // Roll the row forward anyway and report the orphan for cleanup.
            console.error(`dam-relocate: orphaned source ${curBucket}/${curPath}: ${rm.error.message}`)
          }
        }
        patch.storage_bucket = tgtBucket
        patch.storage_path = tgtKey
      }
    }

    const { error: updErr } = await supabase.from('cms_media').update(patch).eq('id', id)
    if (updErr) return errorResponse(`Update failed: ${updErr.message}`, 500, req)

    return jsonResponse(
      { ok: true, id, access_level: access, storage_bucket: patch.storage_bucket ?? row.storage_bucket, storage_path: Object.hasOwn(patch, 'storage_path') ? patch.storage_path : row.storage_path },
      200,
      req,
    )
  } catch (e) {
    return errorResponse(e instanceof Error ? e.message : 'Unexpected error', 500, req)
  }
})
