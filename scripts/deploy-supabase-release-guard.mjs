/**
 * Release preflight for the existing Supabase workflow.
 * No migration execution, job/worker mutation or secret output here.
 * Runtime checks use committed Git metadata and a fixed read-only ledger query.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const VERSION = /^\d{14}$/;
const BLOB = /^[a-f0-9]{40}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const MD5 = /^[a-f0-9]{32}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;
const BASELINE = '00000000000000';
const PREFIX = 'supabase/migrations/';
const HOLD_NAMES = new Set([
  'org_contact_crawl_and_email_sync',
  'venue_email_payload_backfill',
  'entity_email_column_lockdown',
  'email_backfill_gated_and_freemail',
]);
const HOLD_VERSIONS = new Set([
  '99991798706662',
  '99991798711043',
  '99991798716830',
  '99991798707761',
  '99991798713605',
  '99991798716184',
]);
const HOLD_BLOBS = new Set([
  '900d0ac6e7454eafcee0b4d292dc2a7802d8e144', // cms_quality_headroom
  '00a861673ea79035b64d2bace3b104e7c5728ddb', // retain_confirmed_archive_on_empty_import
  'ac825bab0c64d44570f6d944a3ae8b5c7953f352', // retain_confirmed_geographic_archives
  '5a1ca919232bb48156b8dc24a48be74a6a7e3b27', // pace_cms_quality
  '16f1f11251d46d88cd53413dffe18640b5c7dbf8', // exclude_confirmed_nonvenue_archives
  'f4a5dcc9fd70db0562f912e6a9d967ce0e6f0fd0', // reject_rounded_unverified_venue_pins
  'a61a76e28cd561ab027693c47e813db8b10d1f84', // keep_verified_embedded_us_zip
  'db8cabd385dd7c68ddb86a7183e8159e1be181d6',
  '55617a2a04ede6040841bfcba75238931bff6757',
  '46ed2cf3c113c7c05d3a2f0c2a1924f05f87620e', // lgbtq_archives_round3
  '4afa190c32571da43ee5ada2d205a3bd9a1e7240', // landmark_kind_stolperstein
  '03a9dfe589c143fa6662c6fd430b1cd2c01a7cc6', // venue_target_group_review
  '5204c1fe4e04da9daebed9bb3b8656cc25f307a6', // japanese_address_blocks
  '8b4cf3b5b878b153f634bd2f0ab111ee7b8d3b02', // validate_japanese_address_blocks
  // Already applied under new versions. Never replay these sources.
  'a155043c578ee9674893f2b4b6a9293241ed962d', // merchant_overview_reads
  'b51fc1b134c0248e507a4e7c866c461cc8d83e9e', // overpass_query_via_db
  '7af0e59688ee57efeda36b134f439dfb95bb66b9', // venue_social_links_from_sources
  'bf14be7d7800974cdab22906337fbf150ac98e00', // venue_hours_from_sources
  '2e2dc34dda18cf8746f0abcdac210956da34170a', // tripadvisor_venue_enrichment
  '46d573c577527bac682790ff39d5eee96dc89c66', // lgbtq_museums_archives_wikipedia
  '379cd2a3de7b6f768c52f30e70d6c03ff3534c3c', // lgbtq_archives_duplicate_merges
  '1ee253f765da8f8ddcfb8f2e151971f8e5cb9c03', // landmark_photos
  '04afc5a59065a5ec36bd842b0906dcccde27b594',
  'ec9c606be281f2903b2883272ab55e51007b227c',
  '6d2cd6c3d875502917acfd3cbf3f3ad419b1af05',
  '332e8b4ec526f30676fe0f1b843e3392aa643420',
  '4cf2ae301acf5f6ffe3b0456d4ff8d614e756569',
  '3ff512a7ea523e2b18174dcea18ddeed5eac8011',
  'edc9e45f2ba6ace3317455fd27461b7faeecf4e5',
  '13ca4a6e9d92a74450af9523cbf066dbab4c120b',
  'e97a4ff9167d41daa9ffcbbaa8429826cc044ee4',
  '6269d3271dc7a17a5e099f43eaa0a9b36c090bfe',
  '07f3136e49579e5b50d2480941f38602472f0cc9',
  '5f1392ebc1ac27f4d46b4f3ea74dd4db6b833928',
  '8d395b47ea1e1182c4665a503d17ff253aa5effa',
  '00715b91db4556abd953beb0a13099bf87b64e23',
  'e118dd82e19127a689c826ffc804543cd855debb',
  '3f203c853ac99ba4f8b3bd0a5c15e686fbc258d8',
  '6f16e03c9ab73d07780afcf323e1925b7625d431',
  '4032fb08bda6e695744c9c1ca3b3f0e9b0ab2a9a',
  '96969e768781303a924f0b4aeb4ae03fa3765eeb',
  '5a1d6938724a5f860f3488efc0967e877dd74159',
  '34126c41744b922050d2fe8c3da6d1ea0f63c3ac',
  'f97360b30ec74029576380359759a57c24d660bd',
  'ee2ba1901ed8bdd7a6e7efc97eb34174d281cd71',
  '190ae8830f4dc77d710bc98776c558610d1acabf',
  '19da58a6d10a177de7915daaac99939352a03323',
  '858145d0af2258af8cbf4d35652a43a510398b47',
  'f4e247ab99f410caaef361c27979edd2269184a4',
  '8d5a40884c7ea9499d2e4a2e120bf9aa058518dc',
  '004b5c89fd4bf447f48d617497f2e3af087bb15f',
  '7d82c8450bbaf8752079381d50ed72a0bcf50dad',
  'f91903bad9af13fbe168bf3908956dc54a78331f',
  '1070a877d925d386b3a131bab2d84076c6672ceb',
  '127fbec63728d5c1551d0947d1fd70079e037113',
  'be08ad32e8e045d4ef2681d0e3aaae0f37970898',
  'ba146a3c005e6c678a67fa0a3adb8c55a4299888',
  '101f5a1c74a7075e9f7739544c296adca492bf5a',
  '853ee73b416a7c86ac80fdd18c4f1da1c70b67eb',
  '2ef277b51567f020db01d712e604ba3606e2789b',
]);
const FROZEN_TARGETS = new Set(['venue-contact-enrich', 'source-osm-venue']);
// Intentional retention proposal for current externally deployed workers; no endorsement of the source behavior. These are independently observed
// deployed metadata (not inferred Git hashes), and separately the exact
// intended current repository source/import closure and default config.
export const FROZEN_DEPLOYMENT = Object.freeze({
  slug: 'venue-contact-enrich',
  status: 'ACTIVE',
  version: 97,
  updated_at: 1798717574585,
  verify_jwt: true,
  ezbr_sha256: '309c3702ee6c6b5c44e237c5b9851cfb179c828df9060f92e59fef1b96c4587f',
});
export const FROZEN_SOURCE_BLOBS = Object.freeze({
  'supabase/functions/venue-contact-enrich/index.ts': 'eb79060bdf5315cd215f3aa6e6302fe1adb607f4',
  'supabase/functions/_shared/supabase-client.ts': '2952c83db481137f3cd5fca666d856b580a15020',
  'supabase/functions/_shared/circuit-breaker.ts': 'dd9319301b8e3a90216f0cc33095ea2df7d5752c',
  'supabase/functions/_shared/llm-client.ts': '3dc9b92da2d9b06a0e193cef87c23868b5e5ab71',
  'supabase/functions/_shared/enrich-harness.ts': '821f1deadad19953aa56e98fab293980a8765fba',
  'supabase/functions/_shared/ssrf-guard.ts': '7f9398842a3764a26ff8ebb5922d3d32d9a9e589',
  'supabase/functions/_shared/confidence-scoring.ts': '6afe4b8590d62ef0e2d549de492dc63cfc27c3df',
  'supabase/functions/_shared/email-validate.ts': 'e411963bf2a56742d4a00d7019b28b34643ad5e9',
  'supabase/functions/_shared/review-queue-guard.ts': '73818956f8efc764a70c67f4f9fa8d8fd3d17c52',
  'supabase/functions/_shared/timing-safe.ts': '303e167c8929f7828b8d52a8c94863cbe39f5af9',
  'supabase/functions/_shared/ai-gateway.ts': 'aafb6d00a907737d8414a9728f7f73ca507ac099',
  'supabase/functions/_shared/cf-model-map.ts': '0ff1c812b718d00cf8bc0e41af7f48dd56e1ffde',
  'supabase/functions/_shared/llm-usage-log.ts': '2b6b5ee63986137c5866f98271f2ab1574552157',
  'supabase/functions/_shared/llm-router.ts': 'cbab11a7c391f0d44bc939806e47266dc7d7d125',
  'supabase/functions/_shared/llm-cost.ts': 'e4a4758d667fbfb72557ce73094109c3484867de',
  'supabase/functions/_shared/llm-rate-limit.ts': 'c725515ea24c6af8ee964026dd0757f1b0697ea9',
  'supabase/functions/_shared/nvidia-model-map.ts': 'b7e50a5c16d1fa13710fd072e9f3f434489802d4',
  'supabase/functions/_shared/pg-rpc.ts': '8e4e3255466cf80c7bd2440e1555c29b7ef207d1',
  'deno.lock': 'ced55b9663cda064a20f7499999073b8be7612e5',
});
export const FROZEN_ABSENT_DESCRIPTORS = Object.freeze([
  'deno.json',
  'deno.jsonc',
  'import_map.json',
  'supabase/deno.json',
  'supabase/deno.jsonc',
  'supabase/deno.lock',
  'supabase/functions/_shared/deno.json',
  'supabase/functions/_shared/deno.jsonc',
  'supabase/functions/_shared/deno.lock',
  'supabase/functions/_shared/import_map.json',
  'supabase/functions/deno.json',
  'supabase/functions/deno.jsonc',
  'supabase/functions/deno.lock',
  'supabase/functions/import_map.json',
  'supabase/functions/venue-contact-enrich/deno.json',
  'supabase/functions/venue-contact-enrich/deno.jsonc',
  'supabase/functions/venue-contact-enrich/deno.lock',
  'supabase/functions/venue-contact-enrich/import_map.json',
  'supabase/import_map.json',
]);
export const OSM_FROZEN_DEPLOYMENT = Object.freeze({
  // v2019 (2026-12-31 15:16Z) is the #7760 batch redeploy from 2282096d29,
  // whose 22 pinned source blobs equal OSM_FROZEN_SOURCE_BLOBS byte for byte.
  slug: 'source-osm-venue',
  status: 'ACTIVE',
  version: 2021,
  updated_at: 1798730205252,
  verify_jwt: false,
  ezbr_sha256: '749b837e8406cad7741c919fe6fc36666f0c41921e501dc26c5ee70a00e03bef',
});
export const OSM_FROZEN_SOURCE_BLOBS = Object.freeze({
  'supabase/functions/source-osm-venue/index.ts': '01108012aaeb20e5cf91077358a65818d504f15e',
  'supabase/functions/_shared/supabase-client.ts': '2952c83db481137f3cd5fca666d856b580a15020',
  'supabase/functions/_shared/timing-safe.ts': '303e167c8929f7828b8d52a8c94863cbe39f5af9',
  'supabase/functions/_shared/source-adapter.ts': 'a74d5865f4877eeed83efceaf4a09ea65ec75a3f',
  'supabase/functions/_shared/rss-podcast-capture-replay.ts':
    '81531aaf41da73218bbfba4803b087f0ae20319d',
  'supabase/functions/_shared/series-anomaly.ts': 'aae6f3006ad018bc9b6cb82f807510e9808bb72d',
  'supabase/functions/_shared/event-source-contract.ts': '1989311cc95bce5661af7fa7eea5e28f7cf99b04',
  'supabase/functions/_shared/ssrf-guard.ts': '7f9398842a3764a26ff8ebb5922d3d32d9a9e589',
  'supabase/functions/_shared/r2-mirror-warm.ts': '5e9d171bf64453dcd21a1f8b71ebfe4e6d11c9ae',
  'supabase/functions/_shared/report-api-error.ts': '670fefe512d69dc0d069fc2b869435863c588c5a',
  'supabase/functions/_shared/sentry.ts': '47d6e8291556886d3dc4a2b2b7522d2ee2f0219f',
  'supabase/functions/_shared/venue-category.ts': '71f35828c159bda41f2dac8d28e79d7edae15af1',
  'supabase/functions/_shared/osm-accessibility.ts': '92bed91060653a2a41f3add280cb2cf6f056fdc5',
  'supabase/functions/_shared/overpass-fetch.ts': 'bd74b58e2410e6b9ed4c47c3c7589dcd03d74065',
  'supabase/functions/_shared/overpass.ts': '12fdc89788b562912de0d50aa542c34f2685f9fe',
  'supabase/functions/_shared/venue-pipeline-utils.ts': '8ad4c4070ec545160b09c4870e35daa5fececd6b',
  'supabase/functions/_shared/city-scalar-bounds.ts': '97e43fa53b1db48f5b59270448aa7eef3fc6b783',
  'supabase/functions/source-osm-venue/endpoint.ts': '083202a9b5632199dea7f5a04ea79c96dad74c0a',
  'supabase/functions/source-osm-venue/live-fallback.ts':
    'ce4fa2ceeebcb80b6f49e9685f99a98a2903201d',
  'supabase/functions/source-osm-venue/verified-seeds.ts':
    'c21829233297d7c903b8f5c8037c06a2e2919de0',
  'supabase/functions/source-osm-venue/osm-address.ts': 'bc7760ece48caf306643b612ff2240450d5f2a43',
  'deno.lock': 'ced55b9663cda064a20f7499999073b8be7612e5',
});
export const OSM_FROZEN_ABSENT_DESCRIPTORS = Object.freeze(
  FROZEN_ABSENT_DESCRIPTORS.map((path) => path.replace('venue-contact-enrich', 'source-osm-venue')),
);
export const FROZEN_GLOBAL_CONFIG_DIGEST =
  'a1803328c527c9b735e7b43c3b47df2e7382a772274129f1bf20f39d6e1839a2';
export function plannedPinMatches(
  entries,
  configDigest,
  targetConfigMatches,
  slug = 'venue-contact-enrich',
) {
  if (
    !Array.isArray(entries) ||
    configDigest !== FROZEN_GLOBAL_CONFIG_DIGEST ||
    targetConfigMatches !== true ||
    !FROZEN_TARGETS.has(slug)
  )
    return false;
  const expected = Object.entries(
    slug === 'source-osm-venue' ? OSM_FROZEN_SOURCE_BLOBS : FROZEN_SOURCE_BLOBS,
  );
  return (
    entries.length === expected.length &&
    expected.every(
      ([path, blob]) =>
        entries.filter(
          (e) => e.path === path && e.blob === blob && e.type === 'blob' && e.mode === '100644',
        ).length === 1,
    )
  );
}
export function deploymentPinMatches(metadata, slug = 'venue-contact-enrich') {
  return (
    FROZEN_TARGETS.has(slug) &&
    !!metadata &&
    Object.entries(slug === 'source-osm-venue' ? OSM_FROZEN_DEPLOYMENT : FROZEN_DEPLOYMENT).every(
      ([k, v]) => metadata[k] === v,
    )
  );
}
export async function fetchPinnedDeployment(
  token,
  project,
  fetcher = fetch,
  slug = 'venue-contact-enrich',
) {
  // Official metadata GET, never the adjacent /body endpoint. Existing
  // deployment Management token only; no raw bundle/source/response logging.
  if (
    typeof token !== 'string' ||
    !token.trim() ||
    project !== 'xqeacpakadqfxjxjcewc' ||
    !FROZEN_TARGETS.has(slug)
  )
    throw new Error('pin authority unavailable');
  const response = await fetcher(
    'https://api.supabase.com/v1/projects/' + project + '/functions/' + slug,
    {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
    },
  );
  if (!response.ok) throw new Error('pin metadata unavailable');
  return deploymentPinMatches(await response.json(), slug);
}
// Exact owner-approved already-applied originals, independently verified
// against native statement MD5 (newline-joined statement array). They may
// never become new pending SQL; any missing/mismatched receipt aborts release.
export const REVIEWED_DOCUMENTARY = Object.freeze([
  {
    version: '20261231080712',
    path: 'supabase/migrations/20261231080712_keep_verified_administrative_regions.sql',
    blob: '7d1b82b2a670d9d7f419ddf1cb5129e7aec26418',
    digest: 'e2efc8fe12f4ac9bdb1b0feaa86374a1',
  },
  {
    version: '20261231081606',
    path: 'supabase/migrations/20261231081606_keep_corroborated_region.sql',
    blob: '58252b429aafc6a9b445569b03ef0b4cb23f932b',
    digest: '5aea1a0a9cc6042cc96288861e7f6e4a',
  },
  {
    version: '20261231082942',
    path: 'supabase/migrations/20261231082942_distinguish_hamilton_city_and_parish.sql',
    blob: '1a40f4367f714cfe3315d094f2861a5e20c03634',
    digest: 'c7fa01a2d01de587d478e4bac35ca478',
  },
  {
    version: '20261231084430',
    path: 'supabase/migrations/20261231084430_protect_verified_region_and_namesake_centres.sql',
    blob: 'e157e2891532f035250f9190918c0876f5d37ae8',
    digest: 'd98c43208bc6a580b80a115bc97819e6',
  },
  {
    version: '20261231085332',
    path: 'supabase/migrations/20261231085332_keep_verified_location_replays.sql',
    blob: '738cfa31b861a7c1e5af13c5c188992f4570b300',
    digest: 'f4cea1da111f2e7cb49a0550509b6f84',
  },
  {
    version: '20261231085543',
    path: 'supabase/migrations/20261231085543_retain_venue_protection_on_organization_state_edits.sql',
    blob: 'b68ba0cad6f970053c41eb728b953fc5c46fc1ad',
    digest: '579d3acfee60fab91e850e52585a201a',
  },
  {
    version: '20261231090615',
    path: 'supabase/migrations/20261231090615_match_only_at_country_centres.sql',
    blob: 'a10ca689e473c07891edaf89b7dfe59d50bb2b46',
    digest: 'adab623e633469089fa70872676dbd9f',
  },
  {
    version: '20261231091650',
    path: 'supabase/migrations/20261231091650_guard_rounded_reviewed_locations.sql',
    blob: '5535d5e9dce8d003fb8361dc9897a3ed4a2d9a18',
    digest: 'b87e9ff48bf02045ab844ceb304458f4',
  },
  {
    version: '20261231094359',
    path: 'supabase/migrations/20261231094359_keep_verified_municipality_replays.sql',
    blob: 'e7bb7b6ada2df560b33910d0c6e4a9a2297c9e25',
    digest: '88e2053f6ae876a248c2ab76625b94f6',
  },
  {
    version: '20261231095320',
    path: 'supabase/migrations/20261231095320_keep_verified_city_state_replays.sql',
    blob: '1a7f7fa3368ec2cf42bc2ffacab72a6d3393e28a',
    digest: '1037be56673c3bd6ae9d31198e634abd',
  },
  {
    version: '20261231100807',
    path: 'supabase/migrations/20261231100807_guard_verified_local_city_names.sql',
    blob: 'c14483d4a4d65889c7fe9d742087bcb947cf247e',
    digest: 'd6f9865b51388e723fc8cde0144038b4',
  },
  {
    version: '20261231102937',
    path: 'supabase/migrations/20261231102937_guard_verified_capital_region_replays.sql',
    blob: 'efda6d374f1a2d519b293fc68d0280e5405bcf63',
    digest: '59c56a32ae2bcca6255ffec6261de3b0',
  },
  {
    version: '20261231104055',
    path: 'supabase/migrations/20261231104055_normalize_verified_replay_labels.sql',
    blob: '8d697790567a03ec3504b1128a09c37e841cf84b',
    digest: '51d0263dd4b4c8a91f5432e8600d312e',
  },
  {
    version: '20261231120620',
    path: 'supabase/migrations/20261231120620_entity_email_lockdown_fk_relationships.sql',
    blob: '195dc1d6600522b90d9a9e8d4c79db3f35239f0d',
    digest: '527b9fccd3ed69c69e2e0b3a5e31447f',
  },
  {
    version: '99991798680531',
    path: 'supabase/migrations/99991798680531_cms_source_discovery.sql',
    blob: '32edf7624a8c8ae94b518c88789a296280f55dce',
    digest: 'ef241e1d09769094ba656c61c32b8127',
  },
  {
    version: '99991798706663',
    path: 'supabase/migrations/99991798706663_cms_web_run.sql',
    blob: 'b47733113d37b869016e32b20f2b26b47f33514f',
    digest: '6c89c06252ebf13784fbffe80ca3ea84',
  },
  {
    version: '99991798707761',
    path: PREFIX + '99991798707761_venue_email_payload_backfill.sql',
    blob: '6d2cd6c3d875502917acfd3cbf3f3ad419b1af05',
    digest: 'd59f3302b7df1ff17264295a43b4f29e',
  },
  {
    version: '99991798711043',
    path: PREFIX + '99991798711043_org_contact_crawl_and_email_sync.sql',
    blob: 'ec9c606be281f2903b2883272ab55e51007b227c',
    digest: 'b0fbb8f8fbb7f8d18794b66bb48a4c1b',
  },
  {
    version: '99991798713605',
    path: PREFIX + '99991798713605_entity_email_column_lockdown.sql',
    blob: '332e8b4ec526f30676fe0f1b843e3392aa643420',
    digest: 'db3de12246c6bbb15eef864e448a3bf6',
  },
  {
    version: '99991798714773',
    path: PREFIX + '99991798714773_venues_ranked_city_text_unaccent.sql',
    blob: 'aa7443aef09fc325f7579a945c505b734b829df1',
    digest: '6291dbc378b2a8971a7c23443038c389',
  },
  {
    version: '99991798716184',
    path: PREFIX + '99991798716184_email_backfill_gated_and_freemail.sql',
    blob: '4cf2ae301acf5f6ffe3b0456d4ff8d614e756569',
    digest: '4c6e2c01def41c79d01b92f126afed3e',
  },
  {
    version: '99991798716830',
    path: PREFIX + '99991798716830_org_contact_crawl_and_email_sync.sql',
    blob: '04afc5a59065a5ec36bd842b0906dcccde27b594',
    digest: '648b9d811613d328bbb816087685ed9e',
  },
  {
    version: '99991798781001',
    path: 'supabase/migrations/99991798781001_cms_web_retry.sql',
    blob: '0b14e24ff5575b6dea07fb8a87d313e89ee7fa1c',
    digest: 'd3261dc2f65a7b6eb2a375b15bb854af',
  },
  {
    version: '99991798781002',
    path: 'supabase/migrations/99991798781002_cms_web_alternatives.sql',
    blob: '06724acc4a0134555ff3d2f8785a2cccf8f4db82',
    digest: 'e8d15876ca11a3efad4bc43629fe27e2',
  },
  {
    version: '20270101113019',
    path: 'supabase/migrations/20270101113019_protect_reviewed_miches_links.sql',
    blob: '13ca4a6e9d92a74450af9523cbf066dbab4c120b',
    digest: '1a8914158dc01eb584e1c2d751ec5afc',
  },
  {
    version: '20270101114119',
    path: 'supabase/migrations/20270101114119_preserve_verified_event_country.sql',
    blob: 'e97a4ff9167d41daa9ffcbbaa8429826cc044ee4',
    digest: '04111a8a4f5ae6e6d6e3c83d2c9ba4a2',
  },
  {
    version: '20270101122334',
    path: 'supabase/migrations/20270101122334_preserve_reviewed_public_restrooms.sql',
    blob: '6269d3271dc7a17a5e099f43eaa0a9b36c090bfe',
    digest: 'b8af8cd261406c83a1cdd97423502e6a',
  },
  {
    version: '20270101124236',
    path: 'supabase/migrations/20270101124236_preserve_reviewed_public_city_links.sql',
    blob: '07f3136e49579e5b50d2480941f38602472f0cc9',
    digest: '15f11144842c706a0f752bab1629e7cd',
  },
  {
    version: '20270101125004',
    path: 'supabase/migrations/20270101125004_extend_verified_public_city_sources.sql',
    blob: '5f1392ebc1ac27f4d46b4f3ea74dd4db6b833928',
    digest: 'ab55daf7e17c25c3c61fea97ff4863ab',
  },
  {
    version: '20270101125222',
    path: 'supabase/migrations/20270101125222_restore_reviewed_restroom_place_id.sql',
    blob: '8d395b47ea1e1182c4665a503d17ff253aa5effa',
    digest: '263abce5ec54c8afd843384e05bf6101',
  },
  {
    version: '20270101133145',
    path: 'supabase/migrations/20270101133145_prevent_archived_partial_coordinate_replays.sql',
    blob: '00715b91db4556abd953beb0a13099bf87b64e23',
    digest: '8fda57b067f2ff2c725b74976397baca',
  },
  {
    version: '20270101134126',
    path: 'supabase/migrations/20270101134126_preserve_verified_locality_corrections.sql',
    blob: '3ff512a7ea523e2b18174dcea18ddeed5eac8011',
    digest: 'ea2822973bffcf4af1fa5b584d82a740',
  },
  {
    version: '20270101134331',
    path: 'supabase/migrations/20270101134331_protect_verified_ensemble_locality.sql',
    blob: 'edc9e45f2ba6ace3317455fd27461b7faeecf4e5',
    digest: '4d22550d053037181598e5eae7619cf7',
  },
  {
    version: '20270101135225',
    path: 'supabase/migrations/20270101135225_recheck_verified_rural_localities.sql',
    blob: 'e118dd82e19127a689c826ffc804543cd855debb',
    digest: '062384d35d6586f3dbd4e04ebfb50735',
  },
  {
    version: '20270101140458',
    path: 'supabase/migrations/20270101140458_prevent_distinct_rest_area_merges.sql',
    blob: '3f203c853ac99ba4f8b3bd0a5c15e686fbc258d8',
    digest: '45e0478dd78d3906c1176c2f64884498',
  },
  {
    version: '20270101141300',
    path: 'supabase/migrations/20270101141300_protect_reviewed_mobile_unit_locations.sql',
    blob: '6f16e03c9ab73d07780afcf323e1925b7625d431',
    digest: 'fe254f8c316625f5c08c3febd58036eb',
  },
  {
    version: '20270101142621',
    path: 'supabase/migrations/20270101142621_guard_reviewed_city_centres.sql',
    blob: '4032fb08bda6e695744c9c1ca3b3f0e9b0ab2a9a',
    digest: '22f674bd87346e2f59b1a9267303fdc2',
  },
  {
    version: '20270101152148',
    path: 'supabase/migrations/20270101152148_protect_corroborated_source_regions.sql',
    blob: '96969e768781303a924f0b4aeb4ae03fa3765eeb',
    digest: '038ad915f74d2492b4ddbb15d4ed8c72',
  },
  {
    version: '20270101153151',
    path: 'supabase/migrations/20270101153151_exclude_archived_nonvenues_from_city_conflicts.sql',
    blob: '5a1d6938724a5f860f3488efc0967e877dd74159',
    digest: '86c159ccffe9845199c379eee501a445',
  },
  {
    version: '20270101154915',
    path: 'supabase/migrations/20270101154915_guard_reviewed_event_pin_context.sql',
    blob: '34126c41744b922050d2fe8c3da6d1ea0f63c3ac',
    digest: 'ed2f9e671130d06b8fa0824f357607bd',
  },
  {
    version: '20270101155810',
    path: 'supabase/migrations/20270101155810_preserve_reviewed_organization_country.sql',
    blob: 'f97360b30ec74029576380359759a57c24d660bd',
    digest: 'fc8e80236d5dca2e51f96a5d0c3018cf',
  },
  {
    version: '20270101161050',
    path: 'supabase/migrations/20270101161050_protect_reviewed_branch_localities.sql',
    blob: 'ee2ba1901ed8bdd7a6e7efc97eb34174d281cd71',
    digest: '46ef2b582ebb5bcc87c796906e2f1166',
  },
  {
    version: '20270101162335',
    path: 'supabase/migrations/20270101162335_protect_verified_street_addresses.sql',
    blob: '190ae8830f4dc77d710bc98776c558610d1acabf',
    digest: 'c9241ad301e5b7b03fc7219c1a80c66c',
  },
  {
    version: '99991798820205',
    path: 'supabase/migrations/99991798820205_fill_venue_address_parts.sql',
    blob: '19da58a6d10a177de7915daaac99939352a03323',
    digest: 'e2a79a836abf6184209fb9670da3a9e1',
  },
  {
    version: '99991798820349',
    path: 'supabase/migrations/99991798820349_refine_directory_address_parts.sql',
    blob: '858145d0af2258af8cbf4d35652a43a510398b47',
    digest: '3636e68add2b1d6b347bd4e56c28501c',
  },
  {
    version: '99991798820514',
    path: 'supabase/migrations/99991798820514_separate_address_locality.sql',
    blob: 'f4e247ab99f410caaef361c27979edd2269184a4',
    digest: 'd78ede06e512dad8c813a87addcb7e0b',
  },
  {
    version: '99991798820516',
    path: 'supabase/migrations/99991798820516_validate_japanese_address_blocks.sql',
    blob: '8b4cf3b5b878b153f634bd2f0ab111ee7b8d3b02',
    digest: '3c00eea71417c66ada774aa57a3fe938',
  },
  {
    version: '99991798823001',
    replaces: '99991798813961',
    path: 'supabase/migrations/99991798823001_merchant_overview_reads.sql',
    blob: 'a155043c578ee9674893f2b4b6a9293241ed962d',
    digest: '08dd8cffc5a72b22f1d9bc097e26bd70',
  },
  {
    version: '99991798823002',
    replaces: '99991798806198',
    path: 'supabase/migrations/99991798823002_overpass_query_via_db.sql',
    blob: 'b51fc1b134c0248e507a4e7c866c461cc8d83e9e',
    digest: '4fcc045b0488f0a66d34864987c698da',
  },
  {
    version: '99991798823003',
    replaces: '99991798810064',
    path: 'supabase/migrations/99991798823003_venue_social_links_from_sources.sql',
    blob: '7af0e59688ee57efeda36b134f439dfb95bb66b9',
    digest: '9471d24ad77831d9d8a4e53d9512a0bc',
  },
  {
    version: '99991798823004',
    replaces: '99991798810079',
    path: 'supabase/migrations/99991798823004_venue_hours_from_sources.sql',
    blob: 'bf14be7d7800974cdab22906337fbf150ac98e00',
    digest: '846947062da831fafcc3486aeebfd3bc',
  },
  {
    version: '99991798823005',
    replaces: '99991798811038',
    path: 'supabase/migrations/99991798823005_tripadvisor_venue_enrichment.sql',
    blob: '2e2dc34dda18cf8746f0abcdac210956da34170a',
    digest: '50d8818766acb0125ee19c15e55cec0e',
  },
  {
    version: '99991798823006',
    replaces: '99991798811151',
    path: 'supabase/migrations/99991798823006_lgbtq_museums_archives_wikipedia.sql',
    blob: '46d573c577527bac682790ff39d5eee96dc89c66',
    digest: '129ff540743c0850be74434897768a24',
  },
  {
    version: '99991798823007',
    replaces: '99991798811648',
    path: 'supabase/migrations/99991798823007_lgbtq_archives_duplicate_merges.sql',
    blob: '379cd2a3de7b6f768c52f30e70d6c03ff3534c3c',
    digest: '065d651e0090c8e9f18186e4039d91e9',
  },
  {
    version: '99991798823008',
    replaces: '99991798812075',
    path: 'supabase/migrations/99991798823008_landmark_photos.sql',
    blob: '1ee253f765da8f8ddcfb8f2e151971f8e5cb9c03',
    digest: 'ccba6b671864371b797283f275f5f155',
  },
  {
    version: '20270101180439',
    path: 'supabase/migrations/20270101180439_venue_osm_accessibility_due_index.sql',
    blob: '8d5a40884c7ea9499d2e4a2e120bf9aa058518dc',
    digest: '0bcd7f787eae0da6cebe557720620e88',
  },
  {
    version: '20270101180947',
    path: 'supabase/migrations/20270101180947_merchant_overview_covering_indexes.sql',
    blob: '004b5c89fd4bf447f48d617497f2e3af087bb15f',
    digest: 'ca1ad58f70930fdfd157de915eeb41ee',
  },
  {
    version: '99991798824885',
    replaces: '99991798739212',
    path: 'supabase/migrations/99991798824885_berlin_motzstrasse_google_comparison.sql',
    blob: '7d82c8450bbaf8752079381d50ed72a0bcf50dad',
    digest: '9347f079a93a6a8aced780ecc884963a',
  },
  {
    version: '99991798825792',
    replaces: '99991798811590',
    path: 'supabase/migrations/99991798825792_location_stamps_observe.sql',
    blob: 'f91903bad9af13fbe168bf3908956dc54a78331f',
    digest: '2d422203cc3fe9149958636b94688b90',
  },
  {
    version: '99991798825793',
    replaces: '99991798823009',
    path: 'supabase/migrations/99991798825793_body_profile_sizes_owner_only.sql',
    blob: '1070a877d925d386b3a131bab2d84076c6672ceb',
    digest: 'af456e7758e06dd957e2420617f057be',
  },
  {
    version: '99991798827267',
    replaces: '99991798823100',
    originalBlob: 'be08ad32e8e045d4ef2681d0e3aaae0f37970898',
    path: 'supabase/migrations/99991798827267_landmark_personalities.sql',
    blob: '127fbec63728d5c1551d0947d1fd70079e037113',
    digest: '1f0ad07262cad20998f956e7b3895ca6',
  },
  {
    version: '99991798827268',
    replaces: '99991798824226',
    path: 'supabase/migrations/99991798827268_lgbtq_archive_orgs_city_fix.sql',
    blob: 'ba146a3c005e6c678a67fa0a3adb8c55a4299888',
    digest: '97edfab0566af9e8141bc470b366aeb6',
  },
  {
    version: '20270101185105',
    path: 'supabase/migrations/20270101185105_memorial_people_ready_for_approval.sql',
    blob: '101f5a1c74a7075e9f7739544c296adca492bf5a',
    digest: '602692524af13c6e752224ef2f844c88',
  },
  {
    version: '20270101185654',
    path: 'supabase/migrations/20270101185654_landmark_long_description_and_sources.sql',
    blob: '853ee73b416a7c86ac80fdd18c4f1da1c70b67eb',
    digest: '789276260a1fbccba72ef788dc3920c1',
  },
  {
    version: '99991798827269',
    path: 'supabase/migrations/99991798827269_cms_web_search.sql',
    blob: '2ef277b51567f020db01d712e604ba3606e2789b',
    digest: '94b17a282a587b7c2fcf87dd3dbc7588',
  },
  {
    version: '99991798830552',
    path: 'supabase/migrations/99991798830552_lgbtq_archives_wikidata_sweep.sql',
    blob: 'e09c82eea514ca304fd200a15b83f099361e7f6b',
    digest: '1ffb425193b151a9beef557ecc4b2499',
  },
  {
    version: '99991798830633',
    path: 'supabase/migrations/99991798830633_landmark_page_content.sql',
    blob: '7077e4be5f6556163e18bf4631d48fc19d798792',
    digest: '51629aad309e16eae0fb1a22fc4b6c6e',
  },
  {
    version: '20270101205716',
    path: 'supabase/migrations/20270101205716_landmark_kind_stolperstein.sql',
    blob: '4afa190c32571da43ee5ada2d205a3bd9a1e7240',
    digest: '2dbbe306fe3ffdc3f9a36ea2ef315a1c',
  },
  {
    version: '20270101211846',
    path: 'supabase/migrations/20270101211846_venue_target_group_review.sql',
    blob: '03a9dfe589c143fa6662c6fd430b1cd2c01a7cc6',
    digest: '70fbe778600d133b4500976a06119a4c',
  },
  {
    version: '99991798820515',
    path: 'supabase/migrations/99991798820515_japanese_address_blocks.sql',
    blob: '5204c1fe4e04da9daebed9bb3b8656cc25f307a6',
    digest: 'e2059f0680e31b9b91ad97460da54ae9',
  },
  {
    version: '99991798832862',
    path: 'supabase/migrations/99991798832862_landmark_off_city_centroid.sql',
    blob: 'bb28142ed422550c7c78820ea73cbe1ff2f4d275',
    digest: '5a8ecec1987ea87db5099fc73a5dfc65',
  },
  {
    version: '99991798839991',
    path: 'supabase/migrations/99991798839991_directory_closure_rejected_404_guard.sql',
    blob: '20701ab6cb878fa65d9c66d29bc24412e02fb496',
    digest: 'a5553b5f5a824339551241ee6954e89d',
  },
  {
    version: '99991798839992',
    path: 'supabase/migrations/99991798839992_directory_review_actor_profile_fk.sql',
    blob: 'fcffec2678e0f11f86739fbfcc183743c4b31f99',
    digest: '4d73b4f35de9fa47972bfde0c28e5690',
  },
  {
    version: '20270101215048',
    path: 'supabase/migrations/20270101215048_lgbtq_archives_round3.sql',
    blob: '46ed2cf3c113c7c05d3a2f0c2a1924f05f87620e',
    digest: 'c4256810c62e0d3d9c149154b982448f',
  },
  {
    version: '20270102072325',
    path: 'supabase/migrations/20270102072325_keep_verified_embedded_us_zip.sql',
    blob: 'a61a76e28cd561ab027693c47e813db8b10d1f84',
    digest: 'e27efd39071b2f3d7eea678d2b40a62c',
  },
  {
    version: '20270102073200',
    path: 'supabase/migrations/20270102073200_reject_rounded_unverified_venue_pins.sql',
    blob: 'f4a5dcc9fd70db0562f912e6a9d967ce0e6f0fd0',
    digest: '4af5f812b6c8117722cb7d36220b16ec',
  },
  {
    version: '20270102075037',
    path: 'supabase/migrations/20270102075037_exclude_confirmed_nonvenue_archives.sql',
    blob: '16f1f11251d46d88cd53413dffe18640b5c7dbf8',
    digest: 'e2e56ad4dbaf6fe5217ab42e63e5c9bc',
  },
  {
    version: '99991798873296',
    path: 'supabase/migrations/99991798873296_pace_cms_quality.sql',
    blob: '5a1ca919232bb48156b8dc24a48be74a6a7e3b27',
    digest: '92ef33deac0435faeae55ee2a606b736',
  },
  {
    version: '20270102075947',
    path: 'supabase/migrations/20270102075947_retain_confirmed_geographic_archives.sql',
    blob: 'ac825bab0c64d44570f6d944a3ae8b5c7953f352',
    digest: 'd53bf821bb0cfef5e24d39a20ef384c7',
  },
  {
    version: '20270102081202',
    path: 'supabase/migrations/20270102081202_retain_confirmed_archive_on_empty_import.sql',
    blob: '00a861673ea79035b64d2bace3b104e7c5728ddb',
    digest: 'f1e6291417952e735aa5b69c2b4a14c1',
  },
  {
    version: '99991798876498',
    path: 'supabase/migrations/99991798876498_cms_quality_headroom.sql',
    blob: '900d0ac6e7454eafcee0b4d292dc2a7802d8e144',
    digest: '14d9629882806ea36a4a6e3fda3604a3',
  },
]);
// No scheduled writer or compatible edge exceptions approved. Never accept
// caller-provided proof/authorization flags.
export const REVIEWED = Object.freeze({
  documentary: REVIEWED_DOCUMENTARY,
  priorPending: Object.freeze([
    {
      version: '99991798798060',
      path: 'supabase/migrations/99991798798060_event_emails_triggers.sql',
      blob: '7303d77bcdad4c79ecfb432fc2b29889575dedba',
      digest: 'fa9767ab832a4f79fcac34ddbfeca9a1',
      scope: 'approved_prior_ordinary_no_schedule',
    },
    {
      version: '99991798799706',
      path: 'supabase/migrations/99991798799706_venue_memorials_to_landmarks.sql',
      blob: 'ddf28abf6abf16181800d8de71528c592bdb4c1a',
      digest: 'a3d458a63628aeb2d555a3f7329d2bb0',
      scope: 'approved_prior_ordinary_no_schedule',
    },
    {
      version: '99991798803813',
      path: 'supabase/migrations/99991798803813_landmark_memorial_descriptions.sql',
      blob: '6c5d71c86bfd79f19133c527d210697229abdb84',
      digest: 'a1daec3efd3370d40bc34e8714c968af',
      scope: 'approved_prior_ordinary_no_schedule',
    },
    {
      version: '99991798804925',
      path: 'supabase/migrations/99991798804925_landmarks_wikipedia_lgbtq_memorials.sql',
      blob: '9535226ca435eb7a7bc1b67979d64be0d0cc04eb',
      digest: '18c464f00d336abd0ded878dc2be1066',
      scope: 'approved_prior_ordinary_no_schedule',
    },
  ]),
  // Merged migrations that never ran and fell below the applied ceiling while
  // their pull request waited. Each entry allows one move to one later version
  // with byte-identical SQL, and only while neither version has been applied.
  reorders: Object.freeze([
    {
      from: '99991798739212',
      to: '99991798824885',
      name: 'berlin_motzstrasse_google_comparison',
      blob: '7d82c8450bbaf8752079381d50ed72a0bcf50dad',
    },
    {
      from: '99991798811590',
      to: '99991798825792',
      name: 'location_stamps_observe',
      blob: 'f91903bad9af13fbe168bf3908956dc54a78331f',
    },
    {
      from: '99991798823009',
      to: '99991798825793',
      name: 'body_profile_sizes_owner_only',
      blob: '1070a877d925d386b3a131bab2d84076c6672ceb',
    },
  ]),
  compatibleEdges: Object.freeze([]),
});
const SHA256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const normalizedName = (name) => name.replace(/^\d{14}_/, '');
const bad = (reason) => ({ ok: false, reason, pending: [] });

export function inventory(files) {
  if (!Array.isArray(files)) throw new Error('migration inventory unknown');
  const map = new Map();
  const seen = new Set();
  for (const f of files) {
    const m = /^supabase\/migrations\/(\d{14})_([^/\r\n\0]+)\.sql$/.exec(f?.path ?? '');
    if (!m || !BLOB.test(f.blob) || seen.has(m[1]))
      throw new Error('migration inventory invalid/duplicate');
    seen.add(m[1]);
    if (m[1] === BASELINE) continue;
    map.set(m[1], { ...f, version: m[1], name: m[2] });
  }
  return map;
}
export function ledger(rows, count) {
  if (!Array.isArray(rows) || !Number.isSafeInteger(count) || count < 1 || rows.length !== count)
    throw new Error('incomplete ledger');
  const map = new Map();
  const seen = new Set();
  for (const row of rows) {
    if (
      !row ||
      typeof row.version !== 'string' ||
      !VERSION.test(row.version) ||
      typeof row.name !== 'string' ||
      !(row.digest === null || MD5.test(row.digest)) ||
      seen.has(row.version)
    )
      throw new Error('malformed ledger');
    seen.add(row.version);
    if (row.version !== BASELINE) map.set(row.version, row);
  }
  if (!map.size) throw new Error('empty ledger');
  return map;
}
const heldIdentity = (f) =>
  HOLD_VERSIONS.has(f.version) || HOLD_NAMES.has(normalizedName(f.name)) || HOLD_BLOBS.has(f.blob);
export function heldSql(sql) {
  if (typeof sql !== 'string' || !sql.trim()) return true;
  const s = sql.toLowerCase();
  return (
    s.includes('org_contact_enrich') ||
    s.includes('venue-contact-enrich') ||
    [...HOLD_NAMES].some((name) => s.includes(name)) ||
    s.includes('venue_contact_enrich') ||
    (s.includes('venue_sources') && /\bset\s+email\s*=/.test(s)) ||
    (s.includes('primary_venue_id') &&
      s.includes('organizations') &&
      /\bvenues\b/.test(s) &&
      /\bset\s+email\s*=/.test(s))
  );
}
const exact = (a, b) => a && b && a.path === b.path && a.blob === b.blob;
const exactReceipt = (file, row, receipt) =>
  receipt &&
  row &&
  exact(file, receipt) &&
  row.digest !== null &&
  row.digest === receipt.digest &&
  MD5.test(receipt.digest) &&
  normalizedName(row.name) === normalizedName(file.name);
const high = (map) => [...map.keys()].sort().at(-1) ?? BASELINE;

export function planMigrations({
  current,
  previous,
  successful,
  remote,
  readPendingSql,
  reviewed = REVIEWED,
}) {
  if (![current, previous, successful, remote].every((m) => m instanceof Map))
    return bad('inventory_unknown');
  // Historical externally applied held identities are permitted ONLY when exact
  // repository and native receipts match. This records facts, not permission
  // to apply or repeat the behavior. Pending/reintroduced variants still fail closed.
  const historicalReceipt = (version) =>
    Array.isArray(reviewed.documentary) && reviewed.documentary.find((r) => r.version === version);
  const exactHistorical = (version) =>
    exactReceipt(current.get(version), remote.get(version), historicalReceipt(version));
  // Mandatory reviewed historical package: both source and exact native
  // receipt must exist and match, even if it is already on the base.
  if (!Array.isArray(reviewed.documentary)) return bad('documentary_inventory_unknown');
  const approvedReorder = (old, next) =>
    Array.isArray(reviewed.reorders) &&
    reviewed.reorders.some(
      (r) =>
        r.from === old.version &&
        r.to === next?.version &&
        r.to > r.from &&
        [old, next].every((f) => f.blob === r.blob && f.name === r.name) &&
        !current.has(r.from) &&
        !remote.has(r.from) &&
        !remote.has(r.to),
    );
  const docSeen = new Set();
  for (const receipt of reviewed.documentary) {
    if (
      !receipt ||
      typeof receipt.version !== 'string' ||
      !VERSION.test(receipt.version) ||
      docSeen.has(receipt.version) ||
      !exactReceipt(current.get(receipt.version), remote.get(receipt.version), receipt)
    )
      return bad('documentary_receipt_missing_or_mismatch');
    docSeen.add(receipt.version);
  }
  for (const version of HOLD_VERSIONS)
    if (remote.has(version) && !exactHistorical(version))
      return bad('held_version_already_applied');
  for (const row of remote.values())
    if (HOLD_NAMES.has(normalizedName(row.name)) && !exactHistorical(row.version))
      return bad('held_name_already_applied');
  for (const f of current.values())
    if (heldIdentity(f) && !exactHistorical(f.version))
      return bad('held_execution_identity_present');
  // No changes/deletions of already-on-base migrations. The old deferral is
  // obsolete because the later versions were applied externally. Check both latest parent and
  // last successful release so a multi-commit red run cannot hide a move.
  for (const prior of [previous, successful]) {
    for (const f of prior.values()) {
      const next = current.get(f.version);
      if (exact(next, f)) continue;
      // The memorial policy was tightened before deployment. Pin both blobs for that move.
      // Their new native receipts have already been verified above.
      const replacement = reviewed.documentary.find((r) => r.replaces === f.version);
      if (
        replacement &&
        !next &&
        !remote.has(f.version) &&
        (replacement.originalBlob ?? replacement.blob) === f.blob &&
        current.get(replacement.version)?.name === f.name
      ) continue;
      if ([...current.values()].some((moved) => approvedReorder(f, moved))) continue;
      return bad('base_migration_identity_changed');
    }
  }
  const pending = [];
  for (const row of remote.values()) {
    const f = current.get(row.version);
    if (!f) return bad('remote_only_migration');
    if (row.name && normalizedName(row.name) !== normalizedName(f.name))
      return bad('applied_name_mismatch');
    if (!previous.has(row.version) && !successful.has(row.version)) {
      const receipts = reviewed.documentary.filter((r) => r.version === row.version);
      if (receipts.length !== 1 || !exactReceipt(f, row, receipts[0]))
        return bad('new_historical_receipt_unverified');
    }
  }
  const ceiling = high(remote);
  for (const f of current.values()) {
    if (remote.has(f.version)) continue;
    if (f.version <= ceiling) return bad('out_of_order_pending');
    // Prevent same source at a different execution identity, even when Git
    // reports delete/add instead of a rename.
    for (const prior of [previous, successful]) {
      if (
        [...prior.values()].some(
          (old) =>
            old.version !== f.version && old.blob === f.blob && !approvedReorder(old, f),
        )
      )
        return bad('moved_execution_identity');
    }
    let sql;
    try {
      sql = readPendingSql(f);
    } catch {
      return bad('pending_source_unknown');
    }
    if (heldSql(sql)) return bad('held_sql_scope_present');
    const coupledScheduledWriter =
      /\bcron\s*\.\s*(?:schedule(?:_in_database)?|alter_job|unschedule)\s*\(|\badmin_automations\b|\bjob_enqueue_automation\b|\bnet\s*\.\s*http_(?:get|post|delete)\s*\(/i.test(
        sql,
      );
    // A coupled writer needs a separately verified disabled-registration and
    // capability rollout contract. No such live release is approved here.
    if (coupledScheduledWriter) return bad('coupled_pending_requires_release_capability');
    if (previous.has(f.version) || successful.has(f.version)) {
      const entries = reviewed.priorPending.filter((r) => r.version === f.version);
      // Exact prospective authorization is a reviewed code entry, never an
      // arbitrary marker supplied by the migration or workflow dispatch.
      if (
        entries.length !== 1 ||
        !exact(entries[0], f) ||
        entries[0].scope !== 'approved_prior_ordinary_no_schedule' ||
        !MD5.test(entries[0].digest)
      )
        return bad('prior_or_coupled_pending_unapproved');
    }
    pending.push(f.version);
  }
  return {
    ok: true,
    reason: pending.length ? 'ordinary_or_exact_reviewed_pending' : 'aligned',
    pending: pending.sort(),
  };
}

export function planEdges({
  targets,
  schemaState,
  artifact,
  pinVerified = false,
  reviewed = REVIEWED,
}) {
  if (
    !Array.isArray(targets) ||
    !DIGEST.test(artifact) ||
    targets.some((t) => !SLUG.test(t)) ||
    new Set(targets).size !== targets.length
  )
    throw new Error('invalid edge inventory');
  const clean = ['unchanged', 'applied'].includes(schemaState);
  const allowed = [],
    held = [],
    retained = [];
  for (const target of targets) {
    if (FROZEN_TARGETS.has(target)) {
      if (pinVerified === true) retained.push(target);
      else held.push(target);
      continue;
    }
    if (clean) {
      allowed.push(target);
      continue;
    }
    // Explicit exact artifact and independently-reviewed dual-schema/nonwriter
    // proof only. No supplied proof, unknown transitive dependency, or
    // implicit success fallback. The current reviewed table is empty.
    const proof = reviewed.compatibleEdges.filter(
      (e) => e.target === target && e.artifact === artifact,
    );
    if (
      proof.length === 1 &&
      DIGEST.test(proof[0].fixtureDigest) &&
      proof[0].kind === 'reviewed_independent_dual_schema_nonwriter'
    )
      allowed.push(target);
    else held.push(target);
  }
  return { allowed, held, retained, failRun: !clean || held.length > 0 || pinVerified !== true };
}

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const gitEntries = (ref, paths) => {
  const out = git(['ls-tree', '-r', '-z', ref, '--', ...paths]);
  return out
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const m = /^(\d+) (blob|tree|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(line);
      if (!m) throw new Error('invalid git tree');
      return { mode: m[1], type: m[2], blob: m[3], path: m[4] };
    });
};
function migrationTree(ref) {
  const entries = gitEntries(ref, ['supabase/migrations']);
  const files = entries.filter(
    (e) =>
      e.path.startsWith(PREFIX) &&
      !e.path.slice(PREFIX.length).includes('/') &&
      e.path.endsWith('.sql'),
  );
  if (
    !files.length ||
    files.some((e) => e.type !== 'blob' || !['100644', '100755'].includes(e.mode))
  )
    throw new Error('unknown migration tree');
  return inventory(files);
}
function verifyPlannedPin(head, slug) {
  const prefix = 'supabase/functions/' + slug;
  const expected = slug === 'source-osm-venue' ? OSM_FROZEN_SOURCE_BLOBS : FROZEN_SOURCE_BLOBS;
  const absent =
    slug === 'source-osm-venue' ? OSM_FROZEN_ABSENT_DESCRIPTORS : FROZEN_ABSENT_DESCRIPTORS;
  // Each direct runtime file must belong to the pin. No unnoticed extra runtime sources.
  const workerFiles = gitEntries(head, [prefix]).filter(
    (e) => !/\.(?:test|spec)\.tsx?$/.test(e.path),
  );
  const wanted = Object.keys(expected).filter((path) => path.startsWith(prefix + '/'));
  if (
    workerFiles.length !== wanted.length ||
    !wanted.every((path) => workerFiles.some((e) => e.path === path))
  )
    return false;
  if (git(['status', '--porcelain', '--untracked-files=all', '--', prefix]).trim()) return false;
  const entries = gitEntries(head, [...Object.keys(expected), ...absent]);
  const config = git(['show', head + ':supabase/config.toml']);
  const py =
    "import sys,tomllib,json,hashlib; c=tomllib.loads(sys.stdin.read()); f=c.pop('functions',{}); slug=sys.argv[1]; valid=(f.get(slug)=={'verify_jwt':False}) if slug=='source-osm-venue' else slug not in f; print(json.dumps([hashlib.sha256(json.dumps(c,sort_keys=True,separators=(',',':')).encode()).hexdigest(),valid]))";
  const [digest, matches] = JSON.parse(
    execFileSync('python3', ['-c', py, slug], { input: config, encoding: 'utf8' }),
  );
  return plannedPinMatches(entries, digest, matches, slug);
}
async function verifyPin(context) {
  try {
    for (const slug of FROZEN_TARGETS) {
      if (
        !verifyPlannedPin(context.head, slug) ||
        !(await fetchPinnedDeployment(
          process.env.SUPABASE_ACCESS_TOKEN,
          process.env.SUPABASE_PROJECT_REF,
          fetch,
          slug,
        ))
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}
function artifactDigest(head) {
  // Conservative transitive binding: all edge sources, shared modules, config
  // and known root dependency descriptors; a change to any invalidates proof.
  const files = gitEntries(head, [
    'supabase/functions',
    'supabase/config.toml',
    'supabase/deno.json',
    'supabase/deno.jsonc',
    'supabase/deno.lock',
    'supabase/import_map.json',
    'deno.json',
    'deno.jsonc',
    'deno.lock',
    'import_map.json',
    'package.json',
    'package-lock.json',
  ]);
  if (
    !files.length ||
    files.some((e) => e.type !== 'blob' || !['100644', '100755'].includes(e.mode)) ||
    !files.some((e) => e.path === 'supabase/config.toml')
  )
    throw new Error('unknown runtime artifact');
  return SHA256(JSON.stringify(files));
}
const LEDGER_QUERY =
  "select count(*)::int as count, coalesce(jsonb_agg(jsonb_build_object('version',version,'name',coalesce(name,''),'digest',md5(array_to_string(statements, chr(10)))) order by version),'[]'::jsonb) as migrations from supabase_migrations.schema_migrations";
export async function fetchLedger(token, project, fetcher = fetch) {
  // Existing deployment secret only, fixed read-only metadata query, no fallback
  // env files, no actual SQL bodies or record values, no response logging.
  if (typeof token !== 'string' || !token.trim() || project !== 'xqeacpakadqfxjxjcewc')
    throw new Error('ledger authority unavailable');
  const res = await fetcher('https://api.supabase.com/v1/projects/' + project + '/database/query', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: LEDGER_QUERY }),
    signal: AbortSignal.timeout(30000),
    redirect: 'error',
  });
  if (!res.ok) throw new Error('ledger unavailable');
  const body = await res.json();
  if (!Array.isArray(body) || body.length !== 1) throw new Error('ledger response incomplete');
  return ledger(body[0].migrations, body[0].count);
}
function currentContext() {
  // The CLI reads the checkout, not just the committed tree. Do not let a
  // generated/untracked migration or tracked post-checkout edit escape scope.
  execFileSync(
    'git',
    [
      'diff',
      '--quiet',
      'HEAD',
      '--',
      'supabase/migrations',
      'supabase/functions',
      'supabase/config.toml',
      'deno.json',
      'deno.jsonc',
      'deno.lock',
      'import_map.json',
      'package.json',
      'package-lock.json',
    ],
    { stdio: 'ignore' },
  );
  const head = git(['rev-parse', 'HEAD']).trim();
  if (!BLOB.test(head)) throw new Error('unknown checkout');
  const current = migrationTree(head);
  const actual = readdirSync('supabase/migrations').filter((n) => n.endsWith('.sql'));
  const entries = gitEntries(head, ['supabase/migrations']).filter(
    (e) =>
      e.path.startsWith(PREFIX) &&
      !e.path.slice(PREFIX.length).includes('/') &&
      e.path.endsWith('.sql'),
  );
  if (actual.length !== entries.length)
    throw new Error('migration checkout differs from committed tree');
  const byPath = new Map(entries.map((e) => [e.path, e]));
  for (const name of actual) {
    const path = PREFIX + name,
      e = byPath.get(path);
    if (!e || !lstatSync(path).isFile())
      throw new Error('migration checkout differs from committed tree');
    const bytes = readFileSync(path);
    const blob = createHash('sha1')
      .update('blob ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex');
    if (blob !== e.blob) throw new Error('migration checkout differs from committed tree');
  }
  return { head, artifact: artifactDigest(head), current };
}
function parents(head) {
  const previous = git(['rev-parse', head + '^']).trim();
  const successful = process.env.DIFF_BASE ?? '';
  if (
    !BLOB.test(previous) ||
    !BLOB.test(successful) ||
    process.env.FORCE_REDEPLOY_ALL === 'true' ||
    process.env.DIFF_BASE_VERIFIED !== 'true'
  )
    throw new Error('unverified successful base');
  // The existing exact GitHub compare verified ancestor before the shallow
  // fetch. Checkout depth 2 cannot independently traverse that ancestry.
  // Only that success branch may set DIFF_BASE_VERIFIED, not HEAD~1 fallback.
  if (git(['rev-parse', successful + '^{commit}']).trim() !== successful)
    throw new Error('unverified successful base');
  return { previous: migrationTree(previous), successful: migrationTree(successful) };
}
const save = (path, state) => writeFileSync(path, JSON.stringify(state), { mode: 0o600 });
function loadState(path, context) {
  const s = JSON.parse(readFileSync(path, 'utf8'));
  if (s.head !== context.head || s.artifact !== context.artifact || !Array.isArray(s.pending))
    throw new Error('stale preflight state');
  return s;
}
async function verifyCleanLedger(context, prior) {
  try {
    const remote = await fetchLedger(
      process.env.SUPABASE_ACCESS_TOKEN,
      process.env.SUPABASE_PROJECT_REF,
    );
    const p = parents(context.head);
    // Only prior exact pending identities may now be applied after successful
    // ordered push. The immutable checkout head binds their source bytes.
    for (const v of prior.pending) {
      const f = context.current.get(v),
        row = remote.get(v);
      if (!f || !row || !row.name || normalizedName(row.name) !== normalizedName(f.name))
        throw new Error('missing postflight receipt');
      const receipt = REVIEWED.priorPending.find((r) => r.version === v);
      if (receipt && !exactReceipt(f, row, receipt)) throw new Error('postflight receipt mismatch');
      p.previous.set(v, f);
    }
    const result = planMigrations({
      ...context,
      ...p,
      remote,
      readPendingSql: (f) => git(['show', context.head + ':' + f.path]),
    });
    return result.ok && result.pending.length === 0;
  } catch {
    return false;
  }
}
async function run() {
  const [mode, path] = process.argv.slice(2);
  if (!path) throw new Error('release state path required');
  const context = currentContext();
  if (mode === 'preflight') {
    let result = bad('preflight_unavailable');
    try {
      if (!(await verifyPin(context))) throw new Error('retained pin unverified');
      const p = parents(context.head);
      const remote = await fetchLedger(
        process.env.SUPABASE_ACCESS_TOKEN,
        process.env.SUPABASE_PROJECT_REF,
      );
      result = planMigrations({
        ...context,
        ...p,
        remote,
        readPendingSql: (f) => git(['show', context.head + ':' + f.path]),
      });
    } catch {
      /* Never print remote response or credentials. */
    }
    save(path, {
      head: context.head,
      artifact: context.artifact,
      pending: result.pending,
      schemaState: result.ok ? (result.pending.length ? 'pending' : 'unchanged') : 'blocked',
    });
    console.error(
      'Release migration preflight: ' + result.reason + '; pending ' + result.pending.length,
    );
    process.stdout.write(result.ok ? (result.pending.length ? 'push' : 'unchanged') : 'blocked');
  } else if (mode === 'recheck') {
    const prior = loadState(path, context);
    let same = false;
    try {
      if (prior.schemaState !== 'pending' || !prior.pending.length)
        throw new Error('no approved pending set');
      if (!(await verifyPin(context))) throw new Error('retained pin unverified');
      const p = parents(context.head);
      const remote = await fetchLedger(
        process.env.SUPABASE_ACCESS_TOKEN,
        process.env.SUPABASE_PROJECT_REF,
      );
      const result = planMigrations({
        ...context,
        ...p,
        remote,
        readPendingSql: (f) => git(['show', context.head + ':' + f.path]),
      });
      same = result.ok && JSON.stringify(result.pending) === JSON.stringify(prior.pending);
    } catch {
      /* Fail closed. */
    }
    if (!same) save(path, { ...prior, schemaState: 'blocked' });
    process.stdout.write(same ? 'push' : 'blocked');
  } else if (mode === 'postflight') {
    const prior = loadState(path, context);
    if (prior.schemaState !== 'pending') throw new Error('postflight without approved pending set');
    const good = await verifyCleanLedger(context, prior);
    save(path, { ...prior, schemaState: good ? 'applied' : 'blocked' });
    process.stdout.write(good ? 'applied' : 'blocked');
  } else if (mode === 'failed') {
    const prior = loadState(path, context);
    save(path, { ...prior, schemaState: 'failed' });
  } else if (mode === 'filter') {
    const prior = loadState(path, context);
    const targets = readFileSync(0, 'utf8').split(/\s+/).filter(Boolean);
    const pinVerified = await verifyPin(context);
    const schemaVerified =
      ['unchanged', 'applied'].includes(prior.schemaState) &&
      (await verifyCleanLedger(context, prior));
    const decision = planEdges({
      targets,
      schemaState: pinVerified && schemaVerified ? prior.schemaState : 'blocked',
      artifact: context.artifact,
      pinVerified,
    });
    if (decision.retained.length)
      console.error(
        'Retained by owner, verified unchanged (not deployed): ' + decision.retained.join(', '),
      );
    else if (pinVerified)
      console.error(
        'Owner-retained deployments verified unchanged (not selected): venue-contact-enrich, source-osm-venue',
      );
    if (!pinVerified)
      console.error('Owner-retained deployment/source pin unverified; no release success.');
    if (decision.held.length)
      console.error('Holding unverified edge deployments: ' + decision.held.join(', '));
    if (!schemaVerified)
      console.error('Native migration ledger changed or unverified; no ordinary edge release.');
    save(path, {
      ...prior,
      schemaState: schemaVerified ? prior.schemaState : 'blocked',
      failRun: decision.failRun,
    });
    process.stdout.write(decision.allowed.join('\n'));
  } else if (mode === 'final') {
    const prior = loadState(path, context);
    const pinVerified = await verifyPin(context);
    const schemaVerified =
      ['unchanged', 'applied'].includes(prior.schemaState) &&
      (await verifyCleanLedger(context, prior));
    if (!pinVerified) console.error('Final owner-retained deployment/source pin unverified.');
    if (!schemaVerified) console.error('Final native migration ledger unverified.');
    if (prior.failRun !== false || !schemaVerified || !pinVerified) process.exitCode = 1;
  } else throw new Error('unknown release guard operation');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    // Name only the guard's own fixed reasons; anything else (network, API) stays opaque.
    const message = String(error?.message ?? '');
    const reason = message.startsWith('Command failed: git diff')
      ? 'checkout has uncommitted changes in the release scope'
      : /^(migration checkout differs from committed tree|unknown checkout|unknown runtime artifact|unknown migration tree|invalid git tree|migration inventory (unknown|invalid\/duplicate)|release state path required|unknown release guard operation|stale preflight state)$/.test(
            message,
          )
        ? message
        : 'unclassified';
    console.error('Release guard unavailable or invalid (' + reason + '); no release proof.');
    process.exitCode = 1;
  });
}
