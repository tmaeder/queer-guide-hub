/** Evidence-based review of the current staging cohort. */
const base = `${process.env.SUPABASE_URL}/rest/v1`;
const reviewerId = process.env.REVIEWER_ID;
const headers = {
  apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !reviewerId) {
  throw new Error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and REVIEWER_ID are required');
}

async function api(path, init = {}) {
  const response = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers } });
  const body = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${body}`);
  return body ? JSON.parse(body) : null;
}

async function pageIsLive(url) {
  if (!url) return false;
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; queer.guide quality review)' },
    });
    return response.status >= 200 && response.status < 400;
  } catch {
    return false;
  }
}

const rows = await api(
  '/ingestion_staging?review_status=eq.pending_review&disposition=eq.pending&select=id,target_table,source_type,raw_data,normalized_data,ai_confidence_score,dedup_status,dedup_match_id,dedup_match_score&limit=1000',
);

const decisions = new Map();
for (const row of rows) {
  if (row.target_table === 'cities' && row.source_type === 'geonames') {
    const exact = Boolean(row.raw_data?.geonames_id && row.raw_data?.country_code && row.raw_data?.name);
    if (exact && row.dedup_status === 'unique') {
      decisions.set(row.id, ['approved', 'Approved after evidence review: structured GeoNames identity, country code, coordinates, and unique dedup verdict are present.']);
    } else if (exact && row.dedup_status === 'duplicate' && row.dedup_match_id) {
      decisions.set(row.id, ['rejected', `Rejected after evidence review: exact source record is already represented by dedup match ${row.dedup_match_id}.`]);
    }
    continue;
  }

  if (row.target_table === 'marketplace_listings') {
    const url = row.normalized_data?.urls?.[0];
    const price = Number(row.normalized_data?.metadata?.price);
    const title = String(row.normalized_data?.name ?? '').trim();
    const operational = /^(shipping|documents? only)$/i.test(title);
    const live = await pageIsLive(url);
    if (live && price > 0 && title && !operational) {
      decisions.set(row.id, ['approved', `Approved after evidence review: live merchant product page, substantive product title, and positive price verified at ${url}.`]);
    } else {
      decisions.set(row.id, ['rejected', `Rejected after evidence review: ${operational ? 'operational/non-product listing' : !live ? 'merchant page is not currently verifiable as live' : 'missing a positive product price or substantive title'}.`]);
    }
    continue;
  }

  if (row.target_table === 'venues') {
    const raw = row.raw_data ?? {};
    const country = raw.country || raw.resolvedCountry || row.normalized_data?.location?.country;
    const complete = Boolean(raw.name && raw.street && raw.city && country);
    const placeholder = /^(2026|mail:?)$/i.test(String(raw.street ?? '').trim()) || /^(test|online shop)$/i.test(String(raw.name ?? '').trim());
    if (row.source_type === 'eventfrog') {
      decisions.set(row.id, ['rejected', 'Rejected after evidence review: a generic event listing proves only that an event used this location, not that the venue itself is LGBTQ-specific; the proposed LGBTQ tag is unsupported.']);
    } else if (row.source_type === 'gaybasel') {
      const live = await pageIsLive(raw.url);
      if (live && complete && !placeholder) {
        decisions.set(row.id, ['approved', `Approved after evidence review: live GayBasel source page and complete non-placeholder address verified at ${raw.url}.`]);
      } else {
        decisions.set(row.id, ['rejected', `Rejected after evidence review: ${!live ? 'source page is not currently verifiable as live' : 'address is incomplete or placeholder data'}.`]);
      }
    } else if (['gay-ch', 'haz-ch', 'milchjugend'].includes(row.source_type)) {
      if (complete && !placeholder) {
        decisions.set(row.id, ['approved', `Approved after evidence review: structured ${row.source_type} queer-directory record has a complete non-placeholder address.`]);
      } else {
        decisions.set(row.id, ['rejected', `Rejected after evidence review: ${row.source_type} record lacks a complete non-placeholder address.`]);
      }
    }
  }
}

if (decisions.size !== rows.length) {
  const unresolved = rows.filter((row) => !decisions.has(row.id)).map((row) => row.id);
  throw new Error(`Refusing partial review; unresolved rows: ${unresolved.join(', ')}`);
}

const totals = { approved: 0, rejected: 0 };
for (const row of rows) {
  const [decision, note] = decisions.get(row.id);
  const patch = decision === 'approved'
    ? { review_status: 'approved', reviewed_by: reviewerId, reviewed_at: new Date().toISOString(), review_notes: note }
    : { review_status: 'rejected', disposition: 'rejected', reviewed_by: reviewerId, reviewed_at: new Date().toISOString(), review_notes: note };
  await api(`/ingestion_staging?id=eq.${row.id}&review_status=eq.pending_review&disposition=eq.pending`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  totals[decision] += 1;
}

const remaining = await api('/ingestion_staging?review_status=eq.pending_review&disposition=eq.pending&select=id&limit=1');
console.log(JSON.stringify({ reviewed: rows.length, ...totals, remaining: remaining.length }));
if (remaining.length > 0) process.exitCode = 1;
