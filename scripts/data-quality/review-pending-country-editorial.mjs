/**
 * Reject pending country editorial drafts that fail the claim-level evidence contract.
 *
 * Required environment:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   REVIEWER_ID
 */

const base = `${process.env.SUPABASE_URL}/rest/v1`;
const headers = {
  apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};
const reviewerId = process.env.REVIEWER_ID;

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !reviewerId) {
  throw new Error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and REVIEWER_ID are required');
}

const genericSources = new Set([
  'https://database.ilga.org/',
  'https://github.com/mledoze/countries',
]);
const note =
  'Rejected after evidence review: this draft makes precise country-specific legal, safety, and cultural claims, but supplies only generic database landing pages and no source hash. The citations do not substantiate the individual claims.';

async function request(path, init = {}) {
  const response = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers } });
  const body = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${body}`);
  return body ? JSON.parse(body) : null;
}

let rejected = 0;
let reconciledDuplicates = 0;
for (let pass = 1; pass <= 10; pass += 1) {
  const drafts = await request(
    '/editorial_drafts?status=eq.pending&entity_type=eq.country&select=id,entity_id,citations,source_hash,draft_long&limit=1000',
  );

  const failed = drafts.filter((draft) => {
    const urls = Array.isArray(draft.citations) ? draft.citations.map((citation) => citation?.url) : [];
    return (
      !draft.source_hash &&
      Boolean(draft.draft_long) &&
      urls.length > 0 &&
      urls.every((url) => genericSources.has(url))
    );
  });

  if (drafts.length !== failed.length) {
    const passedIds = drafts.filter((draft) => !failed.includes(draft)).map((draft) => draft.id);
    throw new Error(`Refusing partial cohort update; ${passedIds.length} draft(s) need individual review: ${passedIds.join(', ')}`);
  }
  if (failed.length === 0) break;

  for (const draft of failed) {
    const prior = await request(
      `/editorial_drafts?entity_type=eq.country&entity_id=eq.${draft.entity_id}&status=eq.rejected&select=id,reviewer_note&limit=1`,
    );
    const reviewedAt = new Date().toISOString();
    if (prior.length > 0) {
      const preserved = JSON.stringify({ id: draft.id, draft_long: draft.draft_long });
      await request(`/editorial_drafts?id=eq.${prior[0].id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          reviewer_id: reviewerId,
          reviewer_note: [prior[0].reviewer_note, note, `Superseded pending revision preserved: ${preserved}`]
            .filter(Boolean)
            .join('\n'),
          reviewed_at: reviewedAt,
        }),
      });
      await request(`/editorial_drafts?id=eq.${draft.id}&status=eq.pending`, { method: 'DELETE' });
      reconciledDuplicates += 1;
    } else {
      await request(`/editorial_drafts?id=eq.${draft.id}&status=eq.pending`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'rejected',
          reviewer_id: reviewerId,
          reviewer_note: note,
          reviewed_at: reviewedAt,
        }),
      });
      rejected += 1;
    }
  }
}

const remaining = await request('/editorial_drafts?status=eq.pending&select=id&limit=1000');
console.log(JSON.stringify({ rejected, reconciledDuplicates, remaining: remaining.length }));
if (remaining.length > 0) process.exitCode = 1;
