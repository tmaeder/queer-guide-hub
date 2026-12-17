import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const appID = 'L47ZVL9S8N';
const index = 'queer_guide_search_pilot';
const key = process.env.ALGOLIA_INDEXING_KEY;
if (!key) throw new Error('Set ALGOLIA_INDEXING_KEY before seeding');
const workdir =
  process.env.ALGOLIA_SUPABASE_WORKDIR ?? fileURLToPath(new URL('../../', import.meta.url));
const limitPerType = {
  venue: 26000,
  city: 18000,
  news: 8000,
  marketplace: 8000,
  event: 6000,
  tag: 8000,
  organization: 6500,
  milestone: 3000,
  personality: 2500,
  festival: 550,
  hotel: 350,
  country: 260,
  queer_village: 200,
  cultural_node: 40,
  guide: 20,
  landmark: 10,
};

async function algolia(path, method = 'GET', body) {
  const response = await fetch(`https://${appID}.algolia.net/1/${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-algolia-application-id': appID,
      'x-algolia-api-key': key,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Algolia ${method} ${path} returned ${response.status}`);
  return response.json();
}

async function waitForTask({ taskID }) {
  let lastStatus;
  for (let attempt = 0; attempt < 45; attempt += 1) {
    const { status } = await algolia(`indexes/${index}/task/${taskID}`);
    if (status === 'published') return;
    lastStatus = status;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Algolia indexing task ${taskID} timed out (${lastStatus})`);
}

async function recordsForType(type, offset, limit) {
  const sql = `
    select doc_id as "objectID", entity_id as "entityId", entity_type as type, left(title, 400) as title,
      left(description, 350) as description, city, country, slug, image_url as "imageUrl",
      facets->>'category' as category, facets->'tags' as tags, facets->'target_groups' as target_groups,
      is_featured, is_featured as featured, is_free, price_min, price_max,
      case when geog is not null then jsonb_build_object('lat', extensions.st_y(geog::extensions.geometry),
        'lng', extensions.st_x(geog::extensions.geometry)) end as _geoloc,
      extract(epoch from start_date) as start_date, extract(epoch from end_date) as end_date,
      case when entity_type = 'event' then coalesce(extract(epoch from end_date),
        extract(epoch from start_date), 253402300799) else 253402300799 end as event_active_until
    from public.search_documents
    where entity_type = '${type}' and safety_gated is false and closed_at is null and title <> ''
      and coalesce(liveness_status, '') not in ('dead','cancelled','dead_link','sold_out')
      and (entity_type <> 'event' or coalesce(end_date,start_date,'infinity') >= now() - interval '1 day')
    order by is_featured desc, updated_at desc, doc_id
    offset ${offset} limit ${limit}`;
  const { stdout } = await exec(
    'supabase',
    ['db', 'query', '--linked', '--agent=no', '-o', 'json', '--workdir', workdir, sql],
    { maxBuffer: 20 * 1024 * 1024, timeout: 90000 },
  );
  return JSON.parse(stdout);
}

const settingsTask = await algolia(`indexes/${index}/settings`, 'PUT', {
    searchableAttributes: [
      'title',
      'unordered(city,country)',
      'unordered(category,tags)',
      'unordered(description)',
    ],
    attributesForFaceting: [
      'type',
      'city',
      'country',
      'category',
      'tags',
      'target_groups',
      'is_featured',
      'is_free',
    ],
    customRanking: ['desc(is_featured)'],
});

// Stable IDs make interrupted initial seeds safe to retry.
const types = Object.entries(limitPerType);
let total = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let next = types.shift(); next; next = types.shift()) {
      const [type, max] = next;
      let count = 0;
      for (let offset = 0; offset < max; offset += 1000) {
        const limit = Math.min(1000, max - offset);
        const records = await recordsForType(type, offset, limit);
        if (records.length) {
          await waitForTask(
            await algolia(`indexes/${index}/batch`, 'POST', {
              requests: records.map((body) => ({ action: 'addObject', body })),
            }),
          );
          count += records.length;
        }
        if (records.length < limit) break;
      }
      total += count;
      console.log(`${type}: ${count}`);
    }
  }),
);
await waitForTask(settingsTask);
console.log(`Indexed ${total} public records`);
