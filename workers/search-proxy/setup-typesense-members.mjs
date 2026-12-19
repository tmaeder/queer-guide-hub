// Prepares the public Typesense collection for signed-in member search.
//
//   TYPESENSE_URL=http://127.0.0.1:8108 TYPESENSE_ADMIN_KEY=… \
//   TYPESENSE_MEMBER_KEY_FILE=./member-key.txt \
//   node workers/search-proxy/setup-typesense-members.mjs
//
// 1. Declares the optional bool field `safety_gated` (no-op if present).
// 2. Proves the anonymous filter `safety_gated:!=true` keeps every document
//    that has no value yet: it must return exactly as many documents as an
//    unfiltered search. If not, it stops before anything else changes.
// 3. Creates a search-only key for the public collection and writes it to
//    TYPESENSE_MEMBER_KEY_FILE (mode 0600, never printed). Skipped when the
//    variable is unset.
//
// Run with `--check` to repeat step 2 and report how many gated documents the
// index holds (after typesense_set_include_gated(true) and the sync drain).
import { writeFile } from 'node:fs/promises';

const COLLECTION = 'queer_guide_public_v1';
const { TYPESENSE_URL, TYPESENSE_ADMIN_KEY, TYPESENSE_MEMBER_KEY_FILE } = process.env;
if (!TYPESENSE_URL || !TYPESENSE_ADMIN_KEY) throw new Error('Set TYPESENSE_URL and TYPESENSE_ADMIN_KEY');
const checkOnly = process.argv.includes('--check');

async function typesense(path, method = 'GET', body) {
  const response = await fetch(new URL(path, TYPESENSE_URL), {
    method,
    headers: { 'content-type': 'application/json', 'x-typesense-api-key': TYPESENSE_ADMIN_KEY },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${await response.text()}`);
  return response.json();
}

async function found(filter) {
  const params = new URLSearchParams({ q: '*', per_page: '0', ...(filter ? { filter_by: filter } : {}) });
  return (await typesense(`/collections/${COLLECTION}/documents/search?${params}`)).found;
}

const collection = await typesense(`/collections/${COLLECTION}`);
const declared = collection.fields.some((field) => field.name === 'safety_gated');
if (!declared) {
  if (checkOnly) throw new Error('safety_gated is not declared yet; run without --check first');
  await typesense(`/collections/${COLLECTION}`, 'PATCH', {
    fields: [{ name: 'safety_gated', type: 'bool', optional: true }],
  });
  console.log('declared safety_gated');
}

const [total, anonymous, gated] = await Promise.all([
  found(), found('safety_gated:!=true'), found('safety_gated:=true'),
]);
console.log(JSON.stringify({ total, anonymous_visible: anonymous, gated }));
if (anonymous + gated !== total) {
  throw new Error(
    `safety_gated:!=true hides ${total - gated - anonymous} documents without a value. ` +
      'Do not set TYPESENSE_GATED_FIELD; the anonymous filter would empty search.',
  );
}

if (!checkOnly && TYPESENSE_MEMBER_KEY_FILE) {
  const { value } = await typesense('/keys', 'POST', {
    description: 'Queer Guide Worker member search',
    actions: ['documents:search'],
    collections: [COLLECTION],
  });
  await writeFile(TYPESENSE_MEMBER_KEY_FILE, value + '\n', { mode: 0o600, flag: 'wx' });
  console.log(`member key written to ${TYPESENSE_MEMBER_KEY_FILE}`);
}
