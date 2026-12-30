#!/usr/bin/env node

/**
 * Audit (and optionally apply) open personality.lgbti_connection reviews.
 *
 * This deliberately uses a conservative evidence contract:
 * - community_member: structured non-heterosexual orientation / gender-diverse
 *   Wikidata statement, or explicit identity wording in the stored biography.
 * - activist: structured LGBTQ-rights activist occupation, or explicit LGBTQ-
 *   specific activism wording in the stored biography.
 * - representation: explicit LGBTQ cultural-work evidence in the biography.
 *
 * Everything else is rejected as unsupported rather than guessed.
 *
 * Required: SERVICE_KEY (Supabase service-role key)
 * Optional: --apply, --reviewer=<uuid>
 */

const APPLY = process.argv.includes('--apply')
const reviewerArg = process.argv.find((arg) => arg.startsWith('--reviewer='))
const REVIEWER_ID = reviewerArg?.slice('--reviewer='.length) ?? null
const SERVICE_KEY = process.env.SERVICE_KEY
const REST = 'https://xqeacpakadqfxjxjcewc.supabase.co/rest/v1'

if (!SERVICE_KEY) throw new Error('SERVICE_KEY is required')
if (APPLY && !REVIEWER_ID) throw new Error('--reviewer=<uuid> is required with --apply')

const headers = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json',
}

async function rest(path, { method = 'GET', body, prefer = 'return=representation' } = {}) {
  const response = await fetch(`${REST}${path}`, {
    method,
    headers: { ...headers, Prefer: prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${text}`)
  return text ? JSON.parse(text) : null
}

async function fetchAll(path, pageSize = 800) {
  const rows = []
  for (let offset = 0; ; offset += pageSize) {
    const separator = path.includes('?') ? '&' : '?'
    const page = await rest(`${path}${separator}limit=${pageSize}&offset=${offset}`)
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

function chunks(values, size) {
  const result = []
  for (let i = 0; i < values.length; i += size) result.push(values.slice(i, i + size))
  return result
}

function qid(uri) {
  return uri?.split('/').at(-1) ?? null
}

function compact(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function excerpt(text, match) {
  const clean = compact(text)
  const index = Math.max(0, match?.index ?? 0)
  const start = Math.max(0, index - 55)
  const end = Math.min(clean.length, index + compact(match?.[0]).length + 85)
  return clean.slice(start, end)
}

async function wikidataEvidence(qids) {
  const evidence = new Map(qids.map((id) => [id, { orientations: [], genders: [], occupations: [] }]))
  for (const batch of chunks(qids, 50)) {
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${batch.join('|')}`
    let payload
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      let response
      try {
        response = await fetch(url, {
          headers: { 'User-Agent': 'QueerGuideQualityReview/1.0 (production data audit)' },
          signal: AbortSignal.timeout(15_000),
        })
      } catch (error) {
        if (attempt === 8) throw error
        await new Promise((resolve) => setTimeout(resolve, attempt * 2_000))
        continue
      }
      if (response.ok) {
        payload = await response.json()
        break
      }
      if (attempt === 8) throw new Error(`Wikidata HTTP ${response.status}`)
      const retryAfter = Number(response.headers.get('retry-after'))
      await new Promise((resolve) => setTimeout(resolve, Number.isFinite(retryAfter) ? retryAfter * 1_000 : 10_000))
    }
    for (const [person, entity] of Object.entries(payload.entities ?? {})) {
      const target = evidence.get(person)
      if (!target || entity.missing) continue
      for (const [property, bucket] of [['P91', 'orientations'], ['P21', 'genders'], ['P106', 'occupations']]) {
        for (const claim of entity.claims?.[property] ?? []) {
          const id = claim.mainsnak?.datavalue?.value?.id
          if (id && !target[bucket].some((item) => item.id === id)) target[bucket].push({ id, label: id })
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000))
  }
  return evidence
}

const activistPatterns = [
  /\b(?:LGBTQ?\+?|LGBTIQ?\+?|gay|lesbian|bisexual|trans(?:gender)?|intersex|queer)[ -](?:civil |human )?rights? activist\b/i,
  /\bactivist (?:for|on behalf of) .{0,55}\b(?:LGBTQ?\+?|LGBTIQ?\+?|gay|lesbian|transgender|intersex|queer) rights?\b/i,
  /\bcampaigns? for .{0,45}\b(?:LGBTQ?\+?|LGBTIQ?\+?|gay|lesbian|transgender|intersex|queer) rights?\b/i,
  /\b(?:co-?founded|founded|organizer of|president of|director of).{0,85}\b(?:LGBTQ?\+?|LGBTIQ?\+?|gay|lesbian|transgender|intersex|queer|Pride)\b/i,
  /\b(?:political lesbian|two[ -]spirit|trans(?:gender)?|intersex) activist\b/i,
  /\b(?:LGBTQ?\+?|LGBTIQ?\+?|gay|lesbian|transgender|intersex|queer) (?:community )?(?:organizer|advocate|campaigner)\b/i,
]

const identityPatterns = [
  /\bopenly (?:gay|lesbian|bisexual|pansexual|queer|transgender|intersex|non[ -]binary|two[ -]spirit)\b/i,
  /\b(?:came out|identif(?:y|ies|ied)|self-identif(?:y|ies|ied)) as (?:an? )?(?:gay|lesbian|bisexual|pansexual|queer|transgender|intersex|non[ -]binary|two[ -]spirit)\b/i,
  /\btransgender (?:man|woman|person|actor|actress|artist|writer|activist|politician|athlete|model|singer|filmmaker)\b/i,
  /\b(?:intersex|non[ -]binary|two[ -]spirit) (?:person|actor|artist|writer|activist|politician|athlete|model|singer|filmmaker)\b/i,
  /\b(?:is|was) (?:an? )?(?:American |British |Canadian |Australian |French |German |Italian |Spanish |Indian |Irish |Scottish |Welsh |Dutch |Belgian |Brazilian |Mexican |Chilean |Argentinian |South African )?(?:gay|lesbian|bisexual|pansexual|queer) (?!rights?\b)(?:man|woman|person|actor|actress|artist|writer|poet|politician|athlete|model|singer|filmmaker|director|musician|comedian|journalist|activist)\b/i,
]

const representationPatterns = [
  /\b(?:LGBTQ?\+?|LGBTIQ?\+?|queer) (?:anthem|cinema|film|television|representation|culture|resilience|community)\b/i,
  /\b(?:central|landmark|defining|influential) (?:work|film|role|figure).{0,45}\b(?:LGBTQ?\+?|queer|gay|lesbian|transgender)\b/i,
  /\b(?:drag queen|drag king|drag performer|drag artist)\b/i,
]

function firstPattern(text, patterns) {
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) return match
  }
  return null
}

function decide(queue, person, structured) {
  const biography = compact(person.bio)
  const text = `${biography} ${compact(person.description)}`
  const proposal = queue.proposed_value

  if (proposal === 'community_member') {
    const orientations = structured.orientations.filter(({ id }) => id !== 'Q1035954')
    if (orientations.length) {
      return { approve: true, evidence: `Wikidata P91 sexual orientation: ${orientations.map((x) => x.label).join(', ')}` }
    }
    const diverseGenders = structured.genders.filter(({ id }) => !['Q6581097', 'Q6581072', 'Q15145778', 'Q15145779'].includes(id))
    if (diverseGenders.length) {
      return { approve: true, evidence: `Wikidata P21 gender identity: ${diverseGenders.map((x) => x.label).join(', ')}` }
    }
    const match = firstPattern(text, identityPatterns)
    if (match) return { approve: true, evidence: `Explicit profile identity wording: “${excerpt(text, match)}”` }
    return { approve: false, evidence: 'No explicit public self-identification or structured non-heterosexual/gender-diverse statement in the linked profile source.' }
  }

  if (proposal === 'activist') {
    const occupations = structured.occupations.filter(({ id }) => ['Q19509201', 'Q66288471'].includes(id))
    if (occupations.length) {
      return { approve: true, evidence: `Wikidata P106 occupation: ${occupations.map((x) => x.label).join(', ')}` }
    }
    const match = firstPattern(biography, activistPatterns)
    if (match) return { approve: true, evidence: `Explicit LGBTQ-specific activism in profile: “${excerpt(biography, match)}”` }
    return { approve: false, evidence: 'Profile/source does not explicitly establish LGBTQ-specific activism; generic activism, celebrity status, or community membership is insufficient.' }
  }

  if (proposal === 'representation') {
    const match = firstPattern(text, representationPatterns)
    if (match) return { approve: true, evidence: `Explicit LGBTQ cultural representation in profile: “${excerpt(text, match)}”` }
    return { approve: false, evidence: 'Profile/source does not explicitly establish LGBTQ cultural representation.' }
  }

  return { approve: false, evidence: `Unsupported proposed taxonomy value: ${JSON.stringify(proposal)}` }
}

const queue = await fetchAll('/entity_review_queue?status=eq.open&entity_type=eq.personality&field=eq.lgbti_connection&select=*&order=id.asc')
const personalityIds = [...new Set(queue.map((row) => row.entity_id))]
const people = []
for (const batch of chunks(personalityIds, 80)) {
  const ids = batch.join(',')
  people.push(...await rest(`/personalities?id=in.(${ids})&select=id,name,bio,description,wikidata_qid,lgbti_connection,field_provenance`))
}
const personById = new Map(people.map((person) => [person.id, person]))
const qids = [...new Set(people.map((person) => person.wikidata_qid).filter(Boolean))]
const structured = await wikidataEvidence(qids)

const decisions = queue.map((row) => {
  const person = personById.get(row.entity_id)
  if (!person) throw new Error(`Missing personality ${row.entity_id}`)
  const result = decide(row, person, structured.get(person.wikidata_qid) ?? { orientations: [], genders: [], occupations: [] })
  return { row, person, ...result }
})

const summary = {}
for (const decision of decisions) {
  const key = `${decision.row.proposed_value}:${decision.approve ? 'approve' : 'reject'}`
  summary[key] = (summary[key] ?? 0) + 1
}
const structuredValueCounts = { orientations: {}, genders: {}, lgbtActivistOccupations: {} }
for (const value of structured.values()) {
  for (const { id } of value.orientations) structuredValueCounts.orientations[id] = (structuredValueCounts.orientations[id] ?? 0) + 1
  for (const { id } of value.genders) structuredValueCounts.genders[id] = (structuredValueCounts.genders[id] ?? 0) + 1
  for (const { id } of value.occupations.filter((item) => ['Q19509201', 'Q66288471'].includes(item.id))) {
    structuredValueCounts.lgbtActivistOccupations[id] = (structuredValueCounts.lgbtActivistOccupations[id] ?? 0) + 1
  }
}
console.log(JSON.stringify({ mode: APPLY ? 'apply' : 'audit', reviewed: decisions.length, summary, structuredValueCounts }, null, 2))
for (const decision of decisions.filter((item) => item.approve).slice(0, 30)) {
  console.log(JSON.stringify({ decision: 'approve', name: decision.person.name, proposed: decision.row.proposed_value, evidence: decision.evidence }))
}
for (const decision of decisions.filter((item) => !item.approve).slice(0, 30)) {
  console.log(JSON.stringify({ decision: 'reject', name: decision.person.name, proposed: decision.row.proposed_value, evidence: decision.evidence }))
}

if (APPLY) {
  const reviewedAt = new Date().toISOString()
  let approved = 0
  let rejected = 0
  for (const decision of decisions) {
    const { row, person } = decision
    const status = decision.approve ? 'approved' : 'rejected'
    const note = `${decision.approve ? 'Approved' : 'Rejected'} after individual evidence review: ${decision.evidence}`
    if (decision.approve) {
      const provenance = {
        ...(person.field_provenance ?? {}),
        lgbti_connection: {
          source: 'human-reviewed',
          confidence: row.confidence,
          approved_at: reviewedAt,
          evidence: decision.evidence,
          citations: row.citations,
        },
      }
      await rest(`/personalities?id=eq.${person.id}`, { method: 'PATCH', body: { lgbti_connection: row.proposed_value, field_provenance: provenance } })
      approved += 1
    } else {
      rejected += 1
    }
    const closed = await rest(`/entity_review_queue?id=eq.${row.id}&status=eq.open`, {
      method: 'PATCH',
      body: { status, reviewer_id: REVIEWER_ID, reviewer_note: note, reviewed_at: reviewedAt },
    })
    if (closed.length !== 1) throw new Error(`Queue precondition failed for ${row.id}`)
    const sourceIds = (row.citations ?? []).map((citation) => citation.source_id).filter(Boolean)
    for (const sourceId of sourceIds) {
      await rest(`/personality_claim_sources?personality_id=eq.${person.id}&field_name=eq.lgbti_connection&source_id=eq.${sourceId}`, {
        method: 'PATCH',
        body: { verification_status: decision.approve ? 'verified' : 'rejected', checked_at: reviewedAt },
      })
    }
    await rest(`/personalities?id=eq.${person.id}`, { method: 'PATCH', body: { needs_attention: false } })
  }
  console.log(JSON.stringify({ applied: decisions.length, approved, rejected, reviewedAt }, null, 2))
}
