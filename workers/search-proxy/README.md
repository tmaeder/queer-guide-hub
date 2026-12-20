# queer-guide-search-proxy

Personalized hybrid search uses Postgres by default: the `search_hybrid` /
`search_facets` / `search_autocomplete` RPCs fuse keyword (FTS + trigram) and
vector (pgvector) legs with RRF in SQL; the Worker layers query embedding
(Workers AI `@cf/baai/bge-m3` via AI Gateway), personalization
(`personalizedRank`), the optional reranker, and safety gating (JWT-verified
`include_gated`) on top. The opt-in Algolia pilot is documented below.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/search` | Hybrid + personalized results |
| POST | `/autocomplete` | Prefix + trigram suggestions |
| POST | `/track` | Record user event (click / save / book / dismiss / view) |
| POST | `/onboarding` | Persist user prefs at signup |
| POST | `/similar` | "More like this" via vector |
| POST | `/recommendations` | Personalized recommendations |
| POST | `/trending` | Trending entities |
| POST | `/feedback` | Search feedback |
| GET | `/go` | Affiliate link redirect (Awin / Amazon wrap) |
| GET | `/admin/analytics` | Search analytics (ADMIN_TOKEN gated) |
| GET | `/health` | Ping |

### `/search` request

```json
{
  "query": "cruisy bar berlin",
  "filters": { "types": ["venues"], "city": "berlin", "lat": 52.5, "lng": 13.4, "radius": 5 },
  "hitsPerPage": 20,
  "user_id": "uuid | null",
  "session_id": "client-generated",
  "lang": "en|de|es|fr",
  "debug": false
}
```

### `/track` request

```json
{
  "user_id": "uuid | null",
  "session_id": "abc",
  "event_type": "click|view|save|favorite|book|attend|dismiss",
  "entity_type": "venue|event|city|personality|news|tag",
  "entity_id": "uuid",
  "metadata": { "city": "berlin", "tags": ["cruisy","bar"] }
}
```

## Deploy

```bash
cd workers/search-proxy
npm i
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_SERVICE_KEY
wrangler secret put SUPABASE_JWT_SECRET   # optional — offline HS256 JWT verify (else GoTrue check)
wrangler secret put SESSION_SIGNING_KEY   # optional — signed session-id cookies
wrangler deploy
```

### AI Gateway

Create a gateway named `qg-search` in the Cloudflare dashboard (AI > AI Gateway). It caches embed + rerank calls.

## Env bindings

| Name | Kind | Source |
|---|---|---|
| `AI` | Workers AI | platform |
| `EMBED_CACHE` | KV | wrangler.toml |
| `SESSION_CACHE` | KV | wrangler.toml |
| `SUPABASE_URL` | secret | `wrangler secret put` |
| `SUPABASE_SERVICE_KEY` | secret | `wrangler secret put` |
| `SUPABASE_JWT_SECRET` | secret | optional, offline JWT verification for safety gating |
| `SESSION_SIGNING_KEY` | secret | optional, HMAC-signed session ids |
| `ALLOWED_ORIGINS` | var | wrangler.toml |
| `AI_GATEWAY_ACCOUNT_ID` | var | wrangler.toml |
| `AI_GATEWAY_NAME` | var | wrangler.toml |
| `EMBED_MODEL` | var | `@cf/baai/bge-m3` (1024-dim, multilingual) |
| `ENABLE_RERANKER` | var | `"1"` to enable the reranker on top-20 |
| `AWIN_AFFILIATE_ID` / `AWIN_MERCHANT_MIDS` / `AMAZON_ASSOCIATES_TAG` | var | affiliate `/go` wrapping |
| `ADMIN_TOKEN` | secret | gates `/admin/analytics` |

## Caveats

1. **Reranker latency.** Adds ~80ms; enabled via `ENABLE_RERANKER=1`.
2. **Personalization cold start.** New users with no events → bias vector null,
   falls back to pure query + interests/home_city nudges via `/onboarding`.
3. **Session id generation.** Client is responsible. UUID v4 in localStorage,
   merged into the user record on signup.
4. **Safety gating.** Gated (high-risk-country) rows are excluded unless the
   caller presents a valid Supabase JWT; verification is fail-closed. See the
   safety-layer notes in the repo CLAUDE.md.

## Algolia pilot

Open `https://queer.guide/search?q=zurich&search_engine=algolia` to use the trial
for searches and autocomplete in that browser tab. Open the same URL with
`search_engine=postgres` to switch back. To stop the trial for everyone, delete
the `ALGOLIA_PILOT` Worker secret. It contains the search-only key and an ISO
expiration in JSON (`{"key":"…","expires":"…"}`). Postgres is the default and
handles failed or empty Algolia calls, browse, deep pagination, and filters
requiring Postgres. Gated results are available through the Postgres path.
Both engines use the same detected city; Search everywhere clears the filter.

The pilot uses a capped snapshot of public, searchable documents. It skips
gated records and groups, and checks returned IDs against Postgres before
displaying them. It does not send account or session IDs to Algolia, and
Algolia query analytics are disabled. Counts and rankings reflect the snapshot.

To seed a fresh pilot index, use `node workers/search-proxy/seed-algolia.mjs` from
a linked Supabase checkout with `ALGOLIA_INDEXING_KEY` in the environment. Pass
entity types as arguments to resume only unfinished types. Set
`ALGOLIA_SUPABASE_WORKDIR` if the linked checkout is elsewhere. The seeder is
for an initial snapshot and interrupted retries. It does not prune an existing
index.

## NAS Typesense pilot

Open `https://queer.guide/search?q=zurich&search_engine=typesense` to opt in for
the current tab. Open the same URL with `search_engine=postgres` to switch back.
Postgres also handles empty, unavailable, unsupported, and stale pilot results.

The Worker uses the `TYPESENSE_NAS` VPC Service binding over a dedicated
Cloudflare Tunnel to the Typesense container. `TYPESENSE_PILOT` contains the
collection-scoped search key and an ISO expiration in JSON. Delete the secret to
disable the pilot for everyone. The NAS serves no public Typesense endpoint.

Run `node workers/search-proxy/seed-typesense.mjs` with `TYPESENSE_URL` set to a
private administration connection, `TYPESENSE_ADMIN_KEY` set to its admin key,
and `ALGOLIA_BROWSE_KEY` set to a key with browse access to the Algolia pilot.
Set `TYPESENSE_SEARCH_KEY_FILE` to create a search-only key in a new local file.
The seeder copies the exact Algolia snapshot and upserts its stable record IDs.

## Default public search on Typesense

Set the collection-scoped `TYPESENSE_PUBLIC_KEY` Worker secret after loading and
verifying the complete `queer_guide_public_v1` collection. Anonymous text
search and autocomplete then use the NAS by default. Authenticated default
search, unsupported searches, and unavailable or stale Typesense results use
Postgres. Explicit `search_engine=postgres` pins Postgres in the current tab.
Use `search_engine=default` to clear that preference, or remove
`TYPESENSE_PUBLIC_KEY` to restore the previous default globally.

Set `TYPESENSE_SYNC_KEY` separately with document import and delete permissions
for that same collection. The Worker cron claims changes to
`search_documents`, imports public rows or removes other IDs, and acknowledges
the exact applied revisions. The sync retains public historical events, while
ordinary search uses the event's end time to exclude expired results.

Set `TYPESENSE_RANKING_MODE=tuned` to use city population for short
autocomplete prefixes and favor venue results for searches such as
`lesbian bar` and `queer bookshop`. Title and query matching still limit the
candidate set.

Set `TYPESENSE_STRUCTURED_SEARCH=1` after backfilling the optional numeric and
geographic fields in the full public index. The Worker adds these fields on
each sync. Structured search uses scope-specific facets and native sorts for
event dates, publication dates, marketplace prices, and distance from a
location. The API also accepts `filters.bounds` (south, west, north, east) and
`filters.distinct` for one result per type, title, and locality. Standard
filters use Postgres when the NAS is unavailable. Bounding box and distinct
queries return 503 when the NAS cannot execute them.

### Search page features (highlights, ranges, facet search, members)

- **Highlights**: every Typesense search asks for `title` and `description`
  highlights. Matches are wrapped in U+0001 … U+0002, never HTML, because
  Typesense does not escape the text around its tags. Hits carry
  `_highlight: { title?, snippet? }`; the page renders them with `<Highlight>`.
- **Range stats** (`facetStats: { price, date }`) are returned for event,
  marketplace, hotel and festival scopes in structured mode. They come from an
  optional extra search entry: if the collection lacks a facet-enabled
  `search_price_low`/`search_price_high`/`search_start`, the main search still
  answers and the page falls back to a 0–1000 price slider.
- **Facet search**: `POST /search` with `facetQuery: { field, q }` (field one of
  tags, city, category, country, target_groups) returns matching values of that
  facet across the whole result set. Without Typesense it answers
  `facetQueryUnsupported: true` and the page filters its own list.
- **Stale hits**: the search page drops hits the snapshot has not caught up
  with instead of discarding the response (which sent common queries to the
  slow Postgres path and, under load, to a 503).
- **Members on Typesense.** Gated rows (criminalising countries) must reach
  the index for members and never for anonymous callers. Do these in order;
  each step is safe to stop after.
  1. On a machine that reaches the NAS:
     `TYPESENSE_URL=… TYPESENSE_ADMIN_KEY=… TYPESENSE_MEMBER_KEY_FILE=./member-key.txt node workers/search-proxy/setup-typesense-members.mjs`.
     It declares `safety_gated`, makes the price/date range fields facetable
     (price slider bounds; drop + re-add, blocks writes ~1 min per 100k docs),
     proves `safety_gated:!=true` still returns every document, and writes a
     search-only member key to the file (0600, never printed). If the proof fails it stops: do not continue.
  2. Set `TYPESENSE_GATED_FIELD = "1"` in `wrangler.toml` and deploy.
     Anonymous Typesense searches now add `safety_gated:!=true`; results do not
     change yet, because the index holds no gated rows.
  3. In SQL (service role): `select public.typesense_set_include_gated(true);`
     It requeues ~57k gated docs; the minute sync drains 400/min (~2.5 h).
     Anonymous hits are also re-checked against `search_documents`, so a gated
     hit cannot reach an anonymous caller even mid-drain.
  4. When `select count(*) from typesense_search_changes` is near 0, run the
     script again with `--check`: `gated` should be close to the number of
     gated rows in `search_documents`.
  5. `wrangler secret put TYPESENSE_MEMBER_KEY` < member-key.txt, then delete
     the file. Verified members now use Typesense.
  Undo: delete the `TYPESENSE_MEMBER_KEY` secret (members back on Postgres),
  then `select public.typesense_set_include_gated(false);` (gated rows deleted
  from the index on the next drain), then unset `TYPESENSE_GATED_FIELD`.
  Known gap: the semantic collection still excludes gated rows, so hybrid
  (`?search_mode=hybrid`) vector matches never include them.

Tuned structured search uses these Typesense 30 synonym sets. Configure them
before enabling both switches.

| Set | Equivalent terms |
| --- | --- |
| `qg-public-synonyms-v1` | LGBTQIA, LGBTQ |
| `qg-venue-synonyms-v1` | bookshop, bookstore; nightclub, discotheque |
| `qg-event-synonyms-v1` | drag performance, drag show |
| `qg-hotel-synonyms-v1` | B&B, bed and breakfast |

## Duplicate candidates from Typesense (run on the NAS)

`scripts/data-quality/typesense-dedup-candidates.mjs` uses Typesense typo
tolerance to find same-city duplicate venues, hotels and organizations. It
needs the admin key, which only the NAS has, and the NAS SSH server refuses
port forwarding (`ssh -L` fails with `administratively prohibited`). So run it
on the NAS with the NAS's own Node (v18 is enough):

```bash
ssh nas 'mkdir -p /tmp/qgdd/data-quality /tmp/qgdd/lib && cat > /tmp/qgdd/data-quality/typesense-dedup-candidates.mjs' < scripts/data-quality/typesense-dedup-candidates.mjs
ssh nas 'cat > /tmp/qgdd/lib/typesense-dedup.mjs' < scripts/lib/typesense-dedup.mjs
ssh nas 'set -a; . /volume1/docker/qg-typesense-pilot/server.env; set +a; cd /tmp/qgdd &&
  TYPESENSE_URL=http://127.0.0.1:18108 TYPESENSE_ADMIN_KEY="$TYPESENSE_API_KEY" \
  node data-quality/typesense-dedup-candidates.mjs --limit 100000; rm -rf /tmp/qgdd' > dedup-run.txt
```

- `scp` does not work here (the NAS SFTP root differs); pipe through `ssh cat`.
- The key comes from `TYPESENSE_API_KEY` in the Typesense container's
  `server.env`, and is never printed or copied off the NAS.
- `--limit` caps documents examined across all types in order (venue first),
  so a small limit never reaches hotels or organizations. The full corpus
  (~50k documents) takes a few minutes.
- It is a dry run: nothing is written. The last line of `dedup-run.txt` is
  `exit=…`; everything before it is a JSON report. `pairs` lists every
  candidate with ids.

To queue the pairs for review without putting the Supabase key on the NAS,
insert `pairs` into `dedup_review_queue` from a machine that has database
access: source `typesense`, reason `typesense_<arm>`, confidence capped at
0.70. Skip any pair already in the queue in any status (so a rejected pair
stays rejected) and any pair whose side has `duplicate_of_id` set. The cap is
load-bearing: `run_dedup_review_autoapprove` merges open pairs above 0.70 for
organizations, hotels and other types without extra gates; at 0.75 it merged 8
organization pairs within 10 minutes. Review in
`/admin/inbox?queue=dedup-review`.

The index holds public documents only while
`api_private.typesense_include_gated()` is false. If gated rows are added (see
above), the pass also proposes pairs among gated venues; they are still
review-only.

## Semantic search and conversational pilot

Use a separate search-only `TYPESENSE_SEMANTIC_KEY` limited to
`queer_guide_public_v1` and `queer_guide_semantic_v1`. The semantic collection
stores 1,024-dimensional BGE-M3 vectors and references public documents
through `document_id`. IDs in the vector collection replace the colon in the
public ID with a hyphen so Typesense can query a saved vector by ID.

Set `TYPESENSE_VECTOR_SYNC_KEY` to a separate import and delete key for the
semantic collection after applying the semantic queue migration. The cron
processes public document changes first, then copies current vectors or
embeds public records without one. It acknowledges only applied revisions.

Use `search_mode=hybrid` on a first-page flat search to fetch keyword and
semantic matches in one NAS request. `relatedHits` contains distinct semantic
matches outside the keyword results. `POST /similar?search_engine=typesense`
uses saved vectors for public records when they are available.

`POST /conversation` requires authentication and
`TYPESENSE_CONVERSATION_MODEL`. Send `query` and optional `types`. Send the
returned `conversationId` for follow-ups. The Worker checks that the
conversation belongs to the caller and validates the current public records
before using them as model context. Responses contain an answer and source
cards. Use a 15-minute conversation history TTL and a restricted model
credential.

For signed-in readers, `assistant_engine=typesense` on a search page opts
“Ask the guide” into this pilot. The existing assistant handles regular
requests and remains available when the pilot is unavailable.
