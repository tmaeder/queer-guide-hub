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

const requestedTypes = process.argv.slice(2);
for (const type of requestedTypes) {
  if (!Object.hasOwn(limitPerType, type)) throw new Error(`Unknown search record type: ${type}`);
}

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
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { status } = await algolia(`indexes/${index}/task/${taskID}`);
    if (status === 'published') return;
    lastStatus = status;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error(`Algolia indexing task ${taskID} timed out (${lastStatus})`);
}

async function recordsForType(type, limit) {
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
      and (entity_type not in ('venue','organization') or api_private.directory_visible(entity_type,entity_id))
      and coalesce(liveness_status, '') not in ('dead','cancelled','dead_link','sold_out')
      and (entity_type <> 'event' or coalesce(end_date,start_date,'infinity') >= now() - interval '1 day')
    order by is_featured desc, updated_at desc, doc_id
    limit ${limit}`;
  const { stdout } = await exec(
    'supabase',
    ['db', 'query', '--linked', '--agent=no', '-o', 'json', '--workdir', workdir, sql],
    { env: { ...process.env, PGSSLMODE: 'require' }, maxBuffer: 80 * 1024 * 1024, timeout: 90000 },
  );
  // Supabase's CLI serializes numeric columns as strings.
  return JSON.parse(stdout).map((record) => ({
    ...record,
    event_active_until: Number(record.event_active_until),
    start_date: record.start_date === null ? null : Number(record.start_date),
    end_date: record.end_date === null ? null : Number(record.end_date),
    price_min: record.price_min === null ? null : Number(record.price_min),
    price_max: record.price_max === null ? null : Number(record.price_max),
  }));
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
const tasks = [settingsTask];
let total = 0;
for (const [type, max] of Object.entries(limitPerType)) {
  if (requestedTypes.length && !requestedTypes.includes(type)) continue;
  // The linked CLI rotates its temporary login role, so read one type at a time.
  const records = await recordsForType(type, max);
  let lastBatch;
  for (let offset = 0; offset < records.length; offset += 1000) {
    lastBatch = await algolia(`indexes/${index}/batch`, 'POST', {
      requests: records.slice(offset, offset + 1000).map((body) => ({ action: 'addObject', body })),
    });
  }
  if (lastBatch) tasks.push(lastBatch);
  total += records.length;
  console.log(`${type}: queued ${records.length} records`);
}
// Let Algolia publish batches while the next type is read. Each type is
// written in order, so its final batch confirms all of its earlier writes.
for (const task of tasks.reverse()) await waitForTask(task);
console.log(`Indexed ${total} public records`);
