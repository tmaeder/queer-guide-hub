#!/usr/bin/env node
// CI-only boundary: never proxy requests or read production data. Existing
// Playwright search fixtures still own exact result assertions. Unknown worker
// paths deliberately fail, rather than masquerading as a successful response.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const SEARCH_ORIGIN = 'http://127.0.0.1:4175';
export const ASSISTANT_ORIGIN = 'http://127.0.0.1:4176';
const ALLOWED_ORIGINS = new Set([
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:4174',
  'http://127.0.0.1:4174',
]);
const TRACK_EVENTS = new Set([
  'click',
  'view',
  'save',
  'favorite',
  'book',
  'attend',
  'dismiss',
  'search_submit',
  'facet_apply',
  'zero_results',
]);
const MAX_BYTES = 16 * 1024;

export function assertLocalWorkerEnvironment(env) {
  if (
    env.QG_CI_LOCAL_ONLY !== '1' ||
    env.VITE_SEARCH_PROXY_URL !== SEARCH_ORIGIN ||
    env.VITE_ASSISTANT_URL !== ASSISTANT_ORIGIN
  ) {
    throw new Error('CI worker fixtures require explicit local-only loopback origins');
  }
}

function reply(res, status, json) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(json));
}

export function createLocalWorkerFixture(kind) {
  if (kind !== 'search' && kind !== 'assistant') throw new Error('Unknown local worker fixture');
  const server = createServer(async (req, res) => {
    const listening = server.address();
    if (
      !listening ||
      typeof listening === 'string' ||
      listening.address !== '127.0.0.1' ||
      req.headers.host !== `127.0.0.1:${listening.port}`
    ) {
      reply(res, 403, { error: 'Local worker fixture only' });
      return;
    }
    if (req.method === 'GET' && req.url === '/healthz' && !req.headers.origin) {
      reply(res, 200, { fixture: kind, local: true });
      return;
    }
    const origin = req.headers.origin;
    if (!ALLOWED_ORIGINS.has(origin)) {
      reply(res, 403, { error: 'Local worker fixture origin required' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    // The required consent test uses /track. The a11y search-popover test
    // needs one deterministic autocomplete result for its exact Berlin query.
    // No auth header is inspected, no request content is stored or forwarded.
    const track = kind === 'search' && req.url === '/track';
    const autocomplete = kind === 'search' && req.url === '/autocomplete';
    if (!track && !autocomplete) {
      reply(res, 503, { error: 'No fixture for this worker endpoint' });
      return;
    }
    if (req.method === 'OPTIONS') {
      const requested = (req.headers['access-control-request-headers'] || '')
        .toLowerCase()
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      if (
        req.headers['access-control-request-method'] !== 'POST' ||
        requested.some((value) => value !== 'content-type' && value !== 'authorization')
      ) {
        reply(res, 403, { error: 'Unsupported fixture preflight' });
        return;
      }
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      });
      res.end();
      return;
    }
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) {
      reply(res, 400, { error: 'Expected a JSON tracking envelope' });
      return;
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size <= MAX_BYTES) chunks.push(chunk);
    }
    if (size > MAX_BYTES) {
      reply(res, 413, { error: 'Tracking fixture payload too large' });
      return;
    }
    try {
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (autocomplete) {
        if (
          data?.query !== 'berlin' ||
          !Number.isInteger(data.limit) ||
          data.limit < 1 ||
          (data.types !== undefined && (!Array.isArray(data.types) || !data.types.includes('city')))
        ) {
          reply(res, 503, { error: 'No fixture for this autocomplete query' });
          return;
        }
        reply(res, 200, {
          suggestions: [
            {
              id: 'ci-autocomplete-berlin',
              objectID: 'ci-autocomplete-berlin',
              type: 'city',
              title: 'CI Berlin fixture',
              country: 'Germany',
              slug: 'berlin',
            },
          ],
        });
        return;
      }
      if (
        !data ||
        !TRACK_EVENTS.has(data.event_type) ||
        typeof data.entity_type !== 'string' ||
        !data.entity_type ||
        typeof data.entity_id !== 'string' ||
        !data.entity_id ||
        typeof data.session_id !== 'string' ||
        !data.session_id
      ) {
        reply(res, 400, { error: 'Invalid tracking fixture envelope' });
        return;
      }
    } catch {
      reply(res, 400, { error: 'Invalid tracking fixture JSON' });
      return;
    }
    reply(res, 200, { success: true });
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assertLocalWorkerEnvironment(process.env);
  const search = createLocalWorkerFixture('search');
  const assistant = createLocalWorkerFixture('assistant');
  search.listen(4175, '127.0.0.1');
  assistant.listen(4176, '127.0.0.1');
}
