import { getServiceClient } from './supabase-client.ts'
import { loadDeniedMarks, loadPlatformRules, logoMarkSha256 } from './platform-domain.ts'
import { probeRealLogo } from './logo-enrichment.ts'
import { mirrorLogoToR2 } from './logo-mirror.ts'
import { blueskyAvatarLogo, canonicalLogoWebsite, facebookPageLogo, fetchLogoResource, genericLogoAsset, inspectLogoBytes, LOGO_QUALITY_VERSION, classifyLogoImage, resolveQualityLogo, socialAvatarAutomatic } from './logo-quality.ts'
import { PERSON_MIN_SCORE, personScore } from './website-photo.ts'

/** Where each table keeps its social profile links. */
const SOCIAL_COLUMN: Record<string, string> = { venues: 'social_links', events: 'social_links', organizations: 'social' }

interface LogoJob {
  entity_table: string; entity_id: string; entity_name: string
  expected_url: string | null; expected_website: string | null; lease: string
  evidence: Record<string, unknown>
}

export async function processQualityLogoJobs(
  db: ReturnType<typeof getServiceClient>, table: string, batchSize: number, dryRun = false, sourceRepair = false,
) {
  if (!['all', 'venues', 'events', 'organizations', 'marketplace_brands'].includes(table)) throw new Error('invalid_logo_table')
  const [rules, denied] = await Promise.all([loadPlatformRules(db), loadDeniedMarks(db)])
  const selected = dryRun
    ? await db.from('logo_quality_jobs').select('*').eq('status', 'pending').limit(batchSize)
    : await db.rpc('logo_quality_claim', { p_table: table, p_limit: batchSize })
  if (selected.error) throw new Error(`logo worklist: ${selected.error.message}`)
  const jobs = ((selected.data ?? []) as LogoJob[]).filter(j => table === 'all' || j.entity_table === table)
  const tally: Record<string, number> = {}
  if (sourceRepair && !dryRun && jobs.length < batchSize) {
    const recovery = await db.rpc('logo_quality_claim_recovery', { p_table: table, p_limit: batchSize - jobs.length })
    if (recovery.error) {
      console.error('Logo recovery claim failed', recovery.error.message)
      tally.source_repair_error = 1
    } else jobs.push(...((recovery.data ?? []) as LogoJob[]))
  }
  const resolutions = new Map<string, ReturnType<typeof resolveQualityLogo>>()
  let cursor = 0
  async function run() {
    while (cursor < jobs.length) {
      const job = jobs[cursor++]
      const repair = job.evidence?.source_repair as { case_id?: string } | undefined
      let outcome: string = 'retry'
      try {
        let locality: string | null = null
        if (['venues','events'].includes(job.entity_table)) {
          const context=await db.from(job.entity_table).select('city').eq('id',job.entity_id).maybeSingle()
          if (context.error) throw new Error(`locality: ${context.error.message}`)
          locality=typeof context.data?.city==='string'?context.data.city:null
        } else if (job.entity_table==='organizations') {
          const context=await db.from('organizations').select('city_id').eq('id',job.entity_id).maybeSingle()
          if (context.error) throw new Error(`locality: ${context.error.message}`)
          if (context.data?.city_id) {
            const city=await db.from('cities').select('name').eq('id',context.data.city_id).maybeSingle()
            if (city.error) throw new Error(`locality: ${city.error.message}`)
            locality=city.data?.name??null
          }
        }
        // A venue and its organization often have the exact same name/site.
        // Reuse a recent completed check instead of fetching the site twice.
        if (job.expected_website) {
          const cached = await db.from('logo_quality_jobs').select('candidate_url,evidence,reason,status')
            .eq('expected_website', job.expected_website).eq('entity_name', job.entity_name)
            .in('status', ['repaired', 'verified', 'review'])
            .gte('checked_at', new Date(Date.now() - 24 * 3600_000).toISOString()).limit(1).maybeSingle()
          if (cached.error) throw new Error(`cache: ${cached.error.message}`)
          const row = cached.data
          if (row && (!repair || row.evidence?.automatic === true) && row.evidence?.version === LOGO_QUALITY_VERSION && row.evidence?.verified_locality===locality && row.candidate_url &&
              !genericLogoAsset(String(row.evidence?.source_url ?? '')) && !denied.has(logoMarkSha256(row.candidate_url) ?? '')) {
            const automatic = row.evidence?.automatic === true &&
              (row.evidence?.on_ink !== true || ['venues', 'marketplace_brands'].includes(job.entity_table))
            const saved = dryRun ? null : await db.rpc('logo_quality_finish', {
              p_table: job.entity_table, p_id: job.entity_id, p_lease: job.lease,
              p_outcome: automatic ? (job.expected_url === row.candidate_url ? 'verified' : 'repaired') : 'review',
              p_url: row.candidate_url, p_reason: row.reason,
              p_evidence: { ...row.evidence, ...(repair ? { source_repair: repair } : {}), automatic, reused_check: true }, p_on_ink: row.evidence?.on_ink === true,
            })
            if (saved?.error) throw new Error(`finish: ${saved.error.message}`)
            outcome = saved?.data ?? (automatic ? 'repaired' : 'review')
            tally[outcome] = (tally[outcome] ?? 0) + 1
            continue
          }
        }
        const knownBad = denied.has(logoMarkSha256(job.expected_url) ?? '') || !!job.evidence?.blocked_url
        const website = typeof job.evidence?.discovered_website === 'string' ? job.evidence.discovered_website : job.expected_website
        const key = `${canonicalLogoWebsite(website)}|${job.entity_name.toLowerCase()}|${locality??''}`
        if (!resolutions.has(key)) resolutions.set(key, resolveQualityLogo(job.entity_name, website, rules, denied, probeRealLogo, locality))
        let resolution = await resolutions.get(key)!
        let recoveredFrom: Record<string, unknown> | undefined
        if (repair && !resolution.candidate?.automatic) {
          const sources = await db.rpc('logo_quality_repair_sources', { p_table: job.entity_table, p_id: job.entity_id, p_lease: job.lease })
          if (sources.error) throw new Error(`logo source discovery: ${sources.error.message}`)
          for (const source of (sources.data ?? []).slice(0, 2)) {
            const nextWebsite = canonicalLogoWebsite(source.website)
            if (!nextWebsite || nextWebsite === canonicalLogoWebsite(website)) continue
            const nextKey = `${nextWebsite}|${job.entity_name.toLowerCase()}|${locality ?? ''}`
            if (!resolutions.has(nextKey)) resolutions.set(nextKey, resolveQualityLogo(job.entity_name, nextWebsite, rules, denied, probeRealLogo, locality))
            const next = await resolutions.get(nextKey)!
            if (next.candidate?.automatic) { resolution = next; recoveredFrom = source; break }
          }
        }
        if (!resolution.candidate && !resolution.retry && SOCIAL_COLUMN[job.entity_table]) {
          // No usable mark on the website (or no website): the profile picture
          // of the row's own Facebook page, then Bluesky profile. Automatic only
          // when the person detector ran and saw nobody; otherwise review.
          const column = SOCIAL_COLUMN[job.entity_table]
          const social = await db.from(job.entity_table).select(column).eq('id', job.entity_id).maybeSingle()
          if (social.error) throw new Error(`social: ${social.error.message}`)
          const links = (social.data as Record<string, unknown> | null)?.[column] as Record<string, unknown> | null
          const link = (k: string) => typeof links?.[k] === 'string' ? links[k] as string : null
          const picture = await facebookPageLogo(link('facebook'), denied) ?? await blueskyAvatarLogo(link('bluesky'), denied)
          if (picture) {
            const platform = picture.source === 'bluesky_avatar' ? 'bluesky' : 'facebook'
            const score = await personScore(picture.bytes)
            const kind = score !== null && score < PERSON_MIN_SCORE ? await classifyLogoImage(picture.bytes, picture.contentType) : null
            const automatic = socialAvatarAutomatic(score, PERSON_MIN_SCORE, kind)
            resolution = {
              ...resolution, candidate: { ...picture, automatic },
              reason: automatic ? `social_avatar:${platform}`
                : score === null ? `social_avatar_person_check_unavailable:${platform}`
                : score >= PERSON_MIN_SCORE ? `social_avatar_shows_person:${platform}`
                : kind === 'other' ? `social_avatar_not_a_logo:${platform}`
                : `social_avatar_logo_check_unavailable:${platform}`,
            }
          }
        }
        const candidate = resolution.candidate
        let candidateUrl: string | null = null
        let reason = resolution.reason
        const evidence: Record<string, unknown> = {
          version: LOGO_QUALITY_VERSION, canonical_website: resolution.website,
          ...(job.evidence?.discovered_website ? {discovered_website:job.evidence.discovered_website} : {}),
          source: candidate?.source ?? null, source_url: candidate?.sourceUrl ?? null,
          width: candidate?.width ?? null, height: candidate?.height ?? null,
          automatic: candidate?.automatic ?? false,
          on_ink: candidate?.onInk ?? false,
          verified_locality: locality,
          ...(repair ? { source_repair: repair } : {}),
          ...(recoveredFrom ? { recovered_from: recoveredFrom } : {}),
        }
        if (candidate && !dryRun) {
          candidateUrl = await mirrorLogoToR2(candidate.bytes, candidate.contentType)
          if (!candidateUrl) throw new Error('mirror_failed')
        }
        // Those two surfaces support a measured fixed background. Other entity
        // surfaces cannot yet guarantee a white mark will remain visible.
        const supportsInk = ['venues', 'marketplace_brands'].includes(job.entity_table)
        if (candidate?.automatic && (!candidate.onInk || supportsInk)) {
          outcome = candidateUrl === job.expected_url ? 'verified' : 'repaired'
        } else if (knownBad) {
          outcome = 'quarantined'
        } else if (resolution.retry) {
          outcome = 'retry'
        } else {
          outcome = 'review'
        }
        if (candidate?.automatic && candidate.onInk && !supportsInk) {
          outcome = knownBad ? 'quarantined' : 'review'
          evidence.automatic = false
          reason = 'white_logo_requires_background_review'
        }
        if (job.expected_url) {
          const prior = await fetchLogoResource(job.expected_url, 2 * 1024 * 1024, 'image/*')
          if (prior) {
            const measured = await inspectLogoBytes(prior)
            evidence.previous_quality = measured
            // A low-resolution result is never "fixed" by asking the CDN to enlarge it.
            if (!candidate?.automatic && !knownBad && !resolution.retry) reason = `${measured.reason}; ${reason}`
          } else evidence.previous_quality = { reason: 'unreachable' }
        }
        if (!dryRun) {
          const saved = await db.rpc('logo_quality_finish', {
            p_table: job.entity_table, p_id: job.entity_id, p_lease: job.lease,
            p_outcome: outcome, p_url: candidateUrl, p_reason: reason,
            p_evidence: evidence, p_on_ink: candidate?.onInk ?? false,
          })
          if (saved.error) throw new Error(`finish: ${saved.error.message}`)
          outcome = saved.data as string
        }
      } catch (e) {
        console.error('Logo quality job failed', job.entity_table, job.entity_id, (e as Error).message)
        if (!dryRun) {
          const saved = await db.rpc('logo_quality_finish', {
            p_table: job.entity_table, p_id: job.entity_id, p_lease: job.lease,
            p_outcome: 'retry', p_url: null, p_reason: 'temporary_processing_failure',
            p_evidence: { version: LOGO_QUALITY_VERSION, ...(repair ? { source_repair: repair } : {}) }, p_on_ink: false,
          })
          outcome = saved.error ? 'error' : saved.data as string
        }
      } finally {
        if (repair?.case_id && !dryRun) {
          const released = await db.rpc('release_review_source_verification', { p_case_id: repair.case_id, p_lease_token: job.lease })
          if (released.error) console.error('Logo source lease release failed', job.entity_id, released.error.message)
        }
      }
      tally[outcome] = (tally[outcome] ?? 0) + 1
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, () => run()))
  return { processed: jobs.length, dry_run: dryRun, ...tally }
}
