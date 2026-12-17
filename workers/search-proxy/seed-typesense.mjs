import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const app = 'L47ZVL9S8N';
const source = 'queer_guide_search_pilot';
const collection = 'queer_guide_search_pilot';
const { ALGOLIA_BROWSE_KEY, TYPESENSE_ADMIN_KEY, TYPESENSE_URL, TYPESENSE_SEARCH_KEY_FILE } =
  process.env;
if (!ALGOLIA_BROWSE_KEY || !TYPESENSE_ADMIN_KEY || !TYPESENSE_URL) {
  throw new Error('Set ALGOLIA_BROWSE_KEY, TYPESENSE_ADMIN_KEY and TYPESENSE_URL');
}

async function typesense(path, method = 'GET', body, contentType = 'application/json') {
  const attempts = method === 'GET' || path.endsWith('import?action=upsert') ? 4 : 1;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let response;
    try {
      response = await fetch(new URL(path, TYPESENSE_URL), {
        method,
        body,
        headers: { 'content-type': contentType, 'x-typesense-api-key': TYPESENSE_ADMIN_KEY },
        signal: AbortSignal.timeout(60000),
      });
    } catch (error) {
      lastError = error;
    }
    if (response?.ok) return response;
    if (response) {
      lastError = new Error(
        `Typesense ${method} ${path} returned ${response.status}: ${await response.text()}`,
      );
      if (response.status < 500 && response.status !== 429) throw lastError;
    }
    if (attempt + 1 < attempts) await delay(1000 * (attempt + 1));
  }
  throw lastError;
}

async function browseSnapshot(cursor) {
  const hosts = [`${app}-dsn.algolia.net`, `${app}.algolia.net`, `${app}-1.algolianet.com`];
  let lastError;
  for (const host of [...hosts, ...hosts]) {
    let response;
    try {
      response = await fetch(`https://${host}/1/indexes/${source}/browse`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-algolia-application-id': app,
          'x-algolia-api-key': ALGOLIA_BROWSE_KEY,
        },
        body: JSON.stringify(cursor ? { cursor } : { hitsPerPage: 1000 }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      lastError = error;
    }
    if (response?.ok) return response.json();
    if (response) {
      lastError = new Error(`Algolia browse failed with HTTP ${response.status}`);
      if (response.status < 500 && response.status !== 429) throw lastError;
    }
  }
  throw lastError;
}

const existing = await (await typesense('/collections')).json();
if (!existing.some(({ name }) => name === collection)) {
  await typesense(
    '/collections',
    'POST',
    JSON.stringify({
      name: collection,
      fields: [
        { name: 'title', type: 'string' },
        { name: 'type', type: 'string', facet: true },
        ...['city', 'country', 'category', 'city_key'].map((name) => ({
          name,
          type: 'string',
          facet: true,
          optional: true,
        })),
        ...['tags', 'target_groups'].map((name) => ({
          name,
          type: 'string[]',
          facet: true,
          optional: true,
        })),
        ...['is_featured', 'is_free'].map((name) => ({
          name,
          type: 'bool',
          facet: true,
          optional: true,
        })),
        { name: 'description', type: 'string', optional: true },
        { name: 'event_active_until', type: 'int64' },
      ],
    }),
  );
}

let cursor;
let total = 0;
const types = {};
do {
  const { hits, cursor: next } = await browseSnapshot(cursor);
  const records = hits.map((hit) => {
    const { objectID, _highlightResult, _snippetResult, ...fields } = hit;
    if (
      typeof objectID !== 'string' ||
      !objectID.startsWith(`${fields.type}:`) ||
      !fields.entityId
    ) {
      throw new Error('Algolia browse returned an invalid record');
    }
    return {
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null)),
      id: objectID,
      event_active_until: Math.trunc(Number(fields.event_active_until)),
      ...(fields.type === 'city'
        ? { city_key: fields.title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() }
        : {}),
    };
  });
  if (records.length) {
    const imported = await typesense(
      `/collections/${collection}/documents/import?action=upsert`,
      'POST',
      records
        .map((record) =>
          JSON.stringify(record).replace(
            /[^\x20-\x7e]/g,
            (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'),
          ),
        )
        .join('\n') + '\n',
      'text/plain',
    );
    const lines = (await imported.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const problem = lines.find((line) => !line.success);
    if (problem || lines.length !== records.length) {
      throw new Error(`Typesense import failed: ${problem?.error ?? 'unexpected result count'}`);
    }
    for (const record of records) types[record.type] = (types[record.type] ?? 0) + 1;
    total += records.length;
    if (total % 10000 === 0) console.log(`Imported ${total} records`);
  }
  cursor = next;
} while (cursor);

const { num_documents } = await (await typesense(`/collections/${collection}`)).json();
if (num_documents !== total)
  throw new Error(`Expected ${total} documents but found ${num_documents}`);
console.log(JSON.stringify({ documents: num_documents, types }));

if (TYPESENSE_SEARCH_KEY_FILE) {
  const response = await typesense(
    '/keys',
    'POST',
    JSON.stringify({
      description: 'Queer Guide Worker search pilot',
      actions: ['documents:search'],
      collections: [collection],
    }),
  );
  const { value } = await response.json();
  await writeFile(TYPESENSE_SEARCH_KEY_FILE, value + '\n', { mode: 0o600, flag: 'wx' });
}
