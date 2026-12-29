import {
  corsResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import { boundedBatch, workBudget } from '../_shared/work-budget.ts'
import { additions, discover, type Profile } from './discover.ts'

const fields = 'id,name,wikidata_qid,social_links'
type Person = Profile & { id: string }
const table = 'personality_media_queue'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const db = getServiceClient()
  const auth = await requireInternalOrAdmin(req, db)
  if (auth instanceof Response) return auth
  if (req.method !== 'POST') return jsonResponse({ error: 'POST required' }, 405, req)
  const body = await req.json().catch(() => ({}))
  const budget = workBudget(85000)
  let catalogLookups = 0
  async function read(url: string) {
    if (url.startsWith('https://v3-cinemeta.strem.io/')) catalogLookups++
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'QueerGuide/1.0 (https://queer.guide; contact@queer.guide)',
        'Accept-Language': 'en-US,en;q=0.8',
      },
      // Search can loop through YouTube redirects until the runtime aborts.
      redirect: url.startsWith('https://www.youtube.com/results?') ? 'manual' : 'follow',
      signal: budget.signal(12000),
    })
    if (!res.ok) {
      await res.body?.cancel()
      if (url.startsWith('https://www.youtube.com/oembed?') && [401, 404, 410].includes(res.status)) {
        return '{}'
      }
      throw new Error(new URL(url).hostname + ' ' + res.status)
    }
    return res.text()
  }
  const eligible = () =>
    db.from('personalities').select(fields).eq('visibility', 'public').is('duplicate_of_id', null).not(
      'is_adult',
      'is',
      true,
    ).not('wikidata_qid', 'is', null)
  if (body.dry_run === true) {
    if (typeof body.slug !== 'string') return jsonResponse({ error: 'slug required' }, 400, req)
    const { data, error } = await eligible().eq('slug', body.slug).maybeSingle()
    if (error) throw error
    if (!data) return jsonResponse({ error: 'No eligible profile' }, 404, req)
    const result = await discover(data, read)
    return jsonResponse(
      { ...result, catalogLookups, patch: additions(data.social_links, result.found) },
      200,
      req,
    )
  }
  const { data: jobs, error } = await db.from(table).select('personality_id,attempts,queued_at')
    .lte('next_attempt_at', new Date().toISOString()).order('next_attempt_at').limit(
      boundedBatch(body.batch_limit, 5, 10),
    )
  if (error) throw error
  let checked = 0, added = 0, retrying = 0
  for (const job of jobs ?? []) {
    if (!budget.canStart(25000)) break
    let issues: string[] = []
    let count = 0
    try {
      const { data: person, error } = await eligible().eq('id', job.personality_id).maybeSingle<Person>()
      if (error) throw error
      if (person) {
        const { found, failures } = await discover(person, read)
        issues = failures
        const patch = additions(person.social_links, found)
        if (Object.keys(patch).length) {
          // Compare the exact snapshot, so a simultaneous CMS edit always wins.
          let update = db.from('personalities').update({
            social_links: { ...person.social_links, ...patch },
          })
            .eq('id', person.id).eq('name', person.name).eq('wikidata_qid', person.wikidata_qid)
            .eq('visibility', 'public').is('duplicate_of_id', null).not('is_adult', 'is', true)
          update = person.social_links === null
            ? update.is('social_links', null)
            : update.eq('social_links', JSON.stringify(person.social_links))
          const saved = await update.select('id').maybeSingle()
          if (saved.error) throw saved.error
          if (!saved.data) issues.push('changed')
          else count = Object.keys(patch).filter((key) => /^media_\d+$/.test(key)).length
        }
      }
    } catch (e) {
      console.error('personality-media', job.personality_id, String(e).slice(0, 180))
      issues.push('lookup')
    }
    const attempts = job.attempts + 1
    const retry = issues.length > 0 && attempts < 5
    const saved = await db.from(table).update({
      attempts,
      issues,
      next_attempt_at: retry ? new Date(Date.now() + 3600000 * 2 ** (attempts - 1)).toISOString() : null,
    }).eq('personality_id', job.personality_id).eq('queued_at', job.queued_at).eq('attempts', job.attempts)
    if (saved.error) throw saved.error
    checked++
    added += count
    if (retry) retrying++
  }
  return jsonResponse({ success: true, checked, added, retrying, catalogLookups }, 200, req)
})
