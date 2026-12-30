/**
 * Unified image fetcher for all entity types.
 * Replaces: fetch-city-images, fetch-country-images, fetch-village-images,
 *           fetch-venue-images, fetch-event-images, fetch-personality-images
 *
 * POST body: { entity_type, batchMode?, batchLimit?, forceUpdate?, dry_run?, ...entityParams }
 */

import {
  getCorsHeaders,
  getServiceClient,
  requireAdmin,
  errorResponse,
  jsonResponse,
} from '../_shared/supabase-client.ts';
import {
  scoreImage as sharedScoreImage,
  pickBest,
  isAcceptable,
  MIN_ACCEPTANCE_SCORE,
} from '../_shared/scoreImage.ts';
import { upsertImageAsset, deriveImageFormat } from '../_shared/image-assets.ts';
import type { ImageSource } from '../_shared/scoreImage.ts';
import { evaluateCover } from '../_shared/image-probe.ts';
import { cityPhotoIsGrounded, validCityPhotoPoint } from '../_shared/city-photo-grounding.ts';
import type { LatLng } from '../_shared/geo-link-guards.ts';
import {
  type ImageResult,
  fetchFromPexels,
  fetchFromUnsplash,
  fetchFromWikimedia,
  fetchWikipediaImage,
  storeImageToStorage,
} from '../_shared/image-search.ts';

type SupabaseClient = ReturnType<typeof getServiceClient>;

// ---------------------------------------------------------------------------
// Entity-specific config
// ---------------------------------------------------------------------------

const COASTAL_CITIES = new Set([
  'amsterdam',
  'venice',
  'venezia',
  'istanbul',
  'stockholm',
  'copenhagen',
  'hamburg',
  'rotterdam',
  'hong kong',
  'singapore',
  'sydney',
  'naples',
  'lisbon',
  'lisboa',
  'oslo',
  'helsinki',
  'piraeus',
  'genoa',
  'marseille',
  'san francisco',
  'seattle',
  'vancouver',
  'dubrovnik',
  'santorini',
  'mykonos',
  'rhodes',
  'heraklion',
  'split',
  'valletta',
  'reykjavik',
  'tallinn',
  'riga',
  'gdansk',
  'cartagena',
  'havana',
  'miami',
]);

const CITY_PRIDE_KEYWORDS: Record<string, string> = {
  // Western Europe — biggest queer hubs
  berlin: 'Berlin Pride Christopher Street Day parade rainbow',
  madrid: 'Madrid Pride Chueca rainbow parade',
  barcelona: 'Barcelona Pride Eixample rainbow parade',
  amsterdam: 'Amsterdam Pride canal parade rainbow',
  paris: 'Paris Pride Marche des Fiertés Marais rainbow',
  london: 'London Pride Soho rainbow parade',
  brussels: 'Brussels Pride rainbow parade',
  vienna: 'Vienna Pride Regenbogenparade rainbow',
  lisbon: 'Lisbon Pride parade rainbow Portugal',
  rome: 'Rome Pride Roma Pride rainbow parade',
  milan: 'Milan Pride parade rainbow',
  cologne: 'Cologne Pride CSD rainbow parade',
  frankfurt: 'Frankfurt Pride CSD rainbow',
  hamburg: 'Hamburg Pride CSD rainbow',
  munich: 'Munich Pride CSD rainbow',
  // Nordics
  stockholm: 'Stockholm Pride parade rainbow',
  copenhagen: 'Copenhagen Pride parade rainbow',
  oslo: 'Oslo Pride parade rainbow',
  helsinki: 'Helsinki Pride parade rainbow',
  reykjavik: 'Reykjavik Pride parade rainbow Iceland',
  // British Isles
  dublin: 'Dublin Pride parade rainbow Ireland',
  manchester: 'Manchester Pride Canal Street rainbow',
  brighton: 'Brighton Pride parade rainbow UK',
  // Mediterranean
  sitges: 'Sitges Pride beach rainbow',
  valletta: 'Malta Pride Valletta rainbow',
  mykonos: 'Mykonos gay beach rainbow',
  'tel aviv': 'Tel Aviv Pride parade rainbow beach',
  // North America
  'new york': 'New York Pride march Stonewall rainbow',
  'san francisco': 'San Francisco Pride Castro rainbow parade',
  'los angeles': 'Los Angeles Pride West Hollywood rainbow',
  chicago: 'Chicago Pride Boystown Northalsted rainbow',
  miami: 'Miami Beach Pride rainbow',
  washington: 'DC Capital Pride rainbow parade',
  atlanta: 'Atlanta Pride rainbow parade',
  seattle: 'Seattle Pride rainbow parade',
  philadelphia: 'Philadelphia Pride Gayborhood rainbow',
  boston: 'Boston Pride rainbow parade',
  toronto: 'Toronto Pride Church Wellesley rainbow parade',
  montreal: 'Montréal Pride Fierté rainbow parade',
  vancouver: 'Vancouver Pride Davie Village rainbow',
  'mexico city': 'Mexico City Marcha del Orgullo rainbow',
  // Latin America
  'são paulo': 'São Paulo Pride Avenida Paulista rainbow',
  'sao paulo': 'São Paulo Pride Avenida Paulista rainbow',
  'rio de janeiro': 'Rio de Janeiro Pride rainbow Copacabana',
  'buenos aires': 'Buenos Aires Marcha del Orgullo rainbow',
  montevideo: 'Montevideo Pride parade rainbow',
  santiago: 'Santiago Chile Pride rainbow parade',
  // Asia-Pacific
  sydney: 'Sydney Mardi Gras parade rainbow Oxford Street',
  melbourne: 'Melbourne Pride Midsumma rainbow',
  auckland: 'Auckland Pride parade rainbow',
  bangkok: 'Bangkok Pride Silom rainbow parade',
  taipei: 'Taipei Pride parade rainbow',
  tokyo: 'Tokyo Rainbow Pride Shinjuku Ni-chome',
  // Africa
  'cape town': 'Cape Town Pride rainbow parade',
  johannesburg: 'Johannesburg Pride rainbow parade',
};

const COUNTRY_KEYWORDS: Record<string, string> = {
  france: 'Paris Eiffel Tower France',
  italy: 'Rome Colosseum Italy',
  spain: 'Barcelona Sagrada Familia Spain',
  germany: 'Berlin Brandenburg Gate Germany',
  'united kingdom': 'London Big Ben England',
  netherlands: 'Amsterdam canals Netherlands',
  sweden: 'Stockholm Sweden',
  norway: 'Norway fjords landscape',
  denmark: 'Copenhagen Denmark Nyhavn',
  greece: 'Santorini Greece',
  portugal: 'Lisbon Portugal',
  switzerland: 'Swiss Alps Switzerland',
  austria: 'Vienna Schoenbrunn Austria',
  poland: 'Krakow Poland old town',
  'czech republic': 'Prague Czech Republic',
  czechia: 'Prague Czech Republic',
  hungary: 'Budapest Parliament Hungary',
  croatia: 'Dubrovnik Croatia',
  ireland: 'Dublin Ireland cliffs',
  belgium: 'Brussels Grand Place Belgium',
  finland: 'Helsinki Finland',
  iceland: 'Iceland landscape Reykjavik',
  romania: 'Bucharest Romania',
  bulgaria: 'Sofia Bulgaria',
  serbia: 'Belgrade Serbia',
  slovenia: 'Ljubljana Slovenia',
  slovakia: 'Bratislava Slovakia',
  lithuania: 'Vilnius Lithuania',
  latvia: 'Riga Latvia',
  estonia: 'Tallinn Estonia old town',
  malta: 'Valletta Malta',
  luxembourg: 'Luxembourg city',
  montenegro: 'Kotor Montenegro',
  albania: 'Tirana Albania',
  'north macedonia': 'Skopje North Macedonia',
  'bosnia and herzegovina': 'Mostar bridge Bosnia',
  moldova: 'Chisinau Moldova',
  'united states': 'New York City Statue of Liberty USA',
  canada: 'Toronto skyline Canada',
  mexico: 'Mexico City Zocalo',
  japan: 'Tokyo Mount Fuji Japan',
  china: 'Beijing Great Wall China',
  india: 'Taj Mahal India',
  'south korea': 'Seoul South Korea',
  thailand: 'Bangkok temple Thailand',
  indonesia: 'Bali Indonesia temple',
  vietnam: 'Hanoi Vietnam',
  philippines: 'Manila Philippines',
  singapore: 'Singapore Marina Bay skyline',
  malaysia: 'Kuala Lumpur Petronas Malaysia',
  turkey: 'Istanbul Hagia Sophia Turkey',
  israel: 'Jerusalem Israel',
  iran: 'Isfahan Iran mosque',
  'saudi arabia': 'Riyadh Saudi Arabia',
  'united arab emirates': 'Dubai Burj Khalifa UAE',
  qatar: 'Doha Qatar skyline',
  jordan: 'Petra Jordan',
  lebanon: 'Beirut Lebanon',
  egypt: 'Cairo Pyramids Giza Egypt',
  'south africa': 'Cape Town Table Mountain South Africa',
  morocco: 'Marrakech Morocco medina',
  kenya: 'Nairobi Kenya safari',
  tanzania: 'Kilimanjaro Tanzania',
  nigeria: 'Lagos Nigeria',
  ghana: 'Accra Ghana',
  ethiopia: 'Addis Ababa Ethiopia',
  tunisia: 'Tunis Tunisia Sidi Bou Said',
  senegal: 'Dakar Senegal',
  brazil: 'Rio de Janeiro Christ Redeemer Brazil',
  argentina: 'Buenos Aires Argentina',
  chile: 'Santiago Chile Andes',
  peru: 'Machu Picchu Peru',
  colombia: 'Cartagena Colombia',
  ecuador: 'Quito Ecuador',
  uruguay: 'Montevideo Uruguay',
  bolivia: 'La Paz Bolivia Uyuni',
  paraguay: 'Asuncion Paraguay',
  venezuela: 'Caracas Venezuela Angel Falls',
  australia: 'Sydney Opera House Australia',
  'new zealand': 'Queenstown New Zealand Milford Sound',
  fiji: 'Fiji islands tropical beach',
  russia: 'Moscow Red Square Russia',
  ukraine: 'Kyiv Ukraine cathedral',
  georgia: 'Tbilisi Georgia Caucasus',
  armenia: 'Yerevan Armenia Ararat',
  azerbaijan: 'Baku Azerbaijan flame towers',
  kazakhstan: 'Astana Kazakhstan',
  uzbekistan: 'Samarkand Uzbekistan Registan',
  cuba: 'Havana Cuba vintage cars',
  jamaica: 'Jamaica beach Caribbean',
  'costa rica': 'Costa Rica rainforest',
  panama: 'Panama City skyline canal',
  guatemala: 'Antigua Guatemala',
  nepal: 'Kathmandu Nepal Himalayas',
  'sri lanka': 'Sigiriya Sri Lanka',
  cambodia: 'Angkor Wat Cambodia',
  myanmar: 'Bagan Myanmar temples',
  laos: 'Luang Prabang Laos',
  mongolia: 'Mongolia steppe landscape',
  bangladesh: 'Dhaka Bangladesh',
  pakistan: 'Lahore Badshahi Mosque Pakistan',
  afghanistan: 'Afghanistan landscape mountains',
  iraq: 'Baghdad Iraq',
  oman: 'Muscat Oman Sultan Qaboos mosque',
  bahrain: 'Manama Bahrain skyline',
  kuwait: 'Kuwait City towers',
  taiwan: 'Taipei 101 Taiwan',
  'hong kong': 'Hong Kong Victoria Harbour skyline',
};

// ---------------------------------------------------------------------------
// Scored image search (city, country, village)
// ---------------------------------------------------------------------------

function scoreCityImage(
  img: ImageResult,
  cityName: string,
  countryName: string,
  point: LatLng,
): number {
  if (!cityPhotoIsGrounded(img, point)) return Number.NEGATIVE_INFINITY;
  return sharedScoreImage({
    alt: img.alt,
    width: img.width,
    height: img.height,
    source: img.source as 'pexels' | 'unsplash' | 'wikimedia',
    subject: { name: cityName, country: countryName },
    subjectType: 'city',
    isPortOrCoastal: COASTAL_CITIES.has(cityName.toLowerCase()),
  });
}

function scoreCountryImage(img: ImageResult, countryName: string, capital?: string): number {
  const base = sharedScoreImage({
    alt: img.alt,
    width: img.width,
    height: img.height,
    source: img.source as 'pexels' | 'unsplash' | 'wikimedia',
    subject: { name: countryName },
    subjectType: 'country',
  });
  if (!Number.isFinite(base)) return base;
  if (capital && (img.alt || '').toLowerCase().includes(capital.toLowerCase())) return base + 30;
  return base;
}

function scoreVillageImage(img: ImageResult, villageName: string, cityName: string): number {
  let s = 0;
  const alt = (img.alt || '').toLowerCase();
  const vl = villageName.toLowerCase();
  const cl = cityName.toLowerCase();

  const queerTerms = [
    'pride',
    'gay',
    'lgbtq',
    'lgbt',
    'queer',
    'rainbow',
    'drag',
    'trans',
    'lesbian',
    'parade',
    'march',
  ];
  let queer = false;
  for (const t of queerTerms) {
    if (alt.includes(t)) {
      s += 30;
      queer = true;
      break;
    }
  }
  if (alt.includes(vl)) s += 40;
  if (alt.includes(cl)) s += 20;
  if (queer && (alt.includes(vl) || alt.includes(cl))) s += 25;
  if (img.source === 'wikimedia') s += 10;
  else if (img.source === 'unsplash') s += 5;
  if (img.width && img.height && img.width / img.height >= 1.2) s += 5;
  for (const t of ['locator', 'map', 'diagram', 'logo', '.png', 'community.png']) {
    if (alt.includes(t)) s -= 30;
  }
  return s;
}

async function findBestScoredImage(
  queries: string[],
  scoreFn: (img: ImageResult) => number,
  pexelsKey?: string,
  unsplashKey?: string,
): Promise<ImageResult | null> {
  for (const query of queries) {
    const fetches: Promise<ImageResult[]>[] = [fetchFromWikimedia(query)];
    if (pexelsKey) fetches.push(fetchFromPexels(pexelsKey, query));
    if (unsplashKey) fetches.push(fetchFromUnsplash(unsplashKey, query));

    const results = (await Promise.all(fetches)).flat();
    if (results.length === 0) continue;

    for (const img of results) img.score = scoreFn(img);
    const best = pickBest(results);
    if (best) return best;
  }
  return null;
}

// ---------------------------------------------------------------------------
// City processing
// ---------------------------------------------------------------------------

async function processCity(
  supabase: SupabaseClient,
  id: string,
  name: string,
  country: string,
  _pK?: string,
  _uK?: string,
  force = false,
) {
  const { data: existing } = await supabase
    .from('cities')
    .select(
      'image_url, image_flagged, curated_image_url, name, latitude, longitude, updated_at, countries(name)',
    )
    .eq('id', id)
    .single();
  if (existing?.curated_image_url)
    return {
      success: true,
      image_url: existing.curated_image_url,
      cached: true,
      source: 'curated',
    };
  if (!force && existing?.image_flagged)
    return { success: false, rejected: true, error: 'City image is held for review' };
  if (!force && !existing?.image_flagged && existing?.image_url)
    return { success: true, image_url: existing.image_url, cached: true };
  if (
    !existing ||
    typeof existing.name !== 'string' ||
    typeof existing.updated_at !== 'string' ||
    !validCityPhotoPoint(existing)
  ) {
    return {
      success: false,
      rejected: true,
      error: 'Stored city identity and coordinates are required for image selection',
    };
  }
  name = existing.name;
  country = linkedPlaceName(existing.countries);

  // Editorial pride-first queries for queer-essential cities. Bias image search
  // toward Pride parades, rainbow imagery, and historic LGBTQ+ landmarks for
  // cities that are queer travel destinations. Falls back to generic landmark
  // queries for everywhere else.
  const cityKey = name.toLowerCase();
  const primaryQuery = CITY_PRIDE_KEYWORDS[cityKey] ?? (country ? `${name} ${country}` : name);
  const queries = [primaryQuery, `${name} city landmark`];
  const best = await findBestScoredImage(queries, (img) =>
    scoreCityImage(img, name, country, existing),
  );

  if (!best || !isAcceptable(best.score)) {
    return { success: false, error: `No acceptable image for ${name}`, rejected: true };
  }

  const storedUrl = await storeImageToStorage(supabase, best.url, 'city-images', 'cities', id);
  const metadata = {
    thumbnail: best.thumbnail,
    alt: best.alt,
    photographer: best.photographer,
    photographer_url: best.photographer_url,
    source: best.source,
    source_id: best.source_id,
    license: best.license,
    score: best.score,
    stored_locally: storedUrl !== best.url,
    updated_at: new Date().toISOString(),
  };

  const { data: changed, error } = await supabase
    .from('cities')
    .update({
      image_url: storedUrl,
      image_metadata: metadata,
      image_flagged: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('updated_at', existing.updated_at)
    .select('id')
    .maybeSingle();
  if (error) return { success: false, error: error.message };
  if (!changed || Array.isArray(changed) || changed.id !== id)
    return { success: false, rejected: true, error: 'City changed during image selection' };

  await upsertImageAsset(supabase, {
    url: storedUrl,
    source: 'scraper',
    source_ref: `${best.source}:${best.source_id}`,
    license: best.license ?? null,
    attribution: best.photographer ?? null,
    alt_text: best.alt ?? null,
    alt_provenance: 'imported',
    width: best.width ?? null,
    height: best.height ?? null,
    format: deriveImageFormat(storedUrl) ?? deriveImageFormat(best.url),
    entity_type: 'city',
    entity_id: id,
    role: 'cover',
  });
  return { success: true, image_url: storedUrl, image_metadata: metadata, cached: false };
}

// ---------------------------------------------------------------------------
// Country processing
// ---------------------------------------------------------------------------

async function processCountry(
  supabase: SupabaseClient,
  id: string,
  name: string,
  capital?: string,
  pK?: string,
  uK?: string,
  force = false,
) {
  const { data: existing } = await supabase
    .from('countries')
    .select('image_url, image_flagged, curated_image_url, image_metadata')
    .eq('id', id)
    .single();
  const existingUrl = existing?.curated_image_url || existing?.image_url;
  const existingMetadata = (existing?.image_metadata ?? {}) as Record<string, unknown>;
  const storedLocally =
    existingMetadata.stored_locally === true ||
    (typeof existingUrl === 'string' && existingUrl.includes('/storage/v1/object/public/'));

  if (!force && !existing?.image_flagged && existingUrl && !storedLocally) {
    // Copying bytes is deterministic only when the source/license is known.
    // Otherwise retain the current public image and ask a reviewer to choose a
    // licensable replacement rather than laundering an unattributed asset.
    if (!existingMetadata.source || !existingMetadata.license) {
      const { data: open } = await supabase
        .from('ai_suggestions')
        .select('id')
        .eq('entity_type', 'country')
        .eq('entity_id', id)
        .eq('suggestion_type', 'image_replacement')
        .eq('status', 'pending')
        .maybeSingle();
      if (!open)
        await supabase.from('ai_suggestions').insert({
          suggestion_type: 'image_replacement',
          entity_type: 'country',
          entity_id: id,
          proposed_value: { action: 'source_licensed_replacement', current_url: existingUrl },
          current_value: { image_url: existingUrl, image_metadata: existingMetadata },
          source: 'rule',
          source_model: 'country-image-governance',
          confidence: 1,
          status: 'pending',
          review_notes:
            'Current external image is missing source or licence metadata; mirroring is blocked.',
        });
      return { success: true, image_url: existingUrl, cached: true, review_required: true };
    }

    const mirrored = await storeImageToStorage(
      supabase,
      existingUrl,
      'country-images',
      'countries',
      id,
    );
    if (mirrored !== existingUrl) {
      const nextMetadata = {
        ...existingMetadata,
        stored_locally: true,
        mirrored_from: existingUrl,
        updated_at: new Date().toISOString(),
      };
      const update = existing?.curated_image_url
        ? {
            curated_image_url: mirrored,
            image_metadata: nextMetadata,
            updated_at: new Date().toISOString(),
          }
        : {
            image_url: mirrored,
            image_metadata: nextMetadata,
            updated_at: new Date().toISOString(),
          };
      const { error: mirrorError } = await supabase.from('countries').update(update).eq('id', id);
      if (mirrorError) return { success: false, error: mirrorError.message };
      await upsertImageAsset(supabase, {
        url: mirrored,
        source: 'scraper',
        source_ref: `${String(existingMetadata.source)}:${existingUrl}`,
        license: String(existingMetadata.license),
        attribution:
          typeof existingMetadata.photographer === 'string' ? existingMetadata.photographer : null,
        alt_text: typeof existingMetadata.alt === 'string' ? existingMetadata.alt : null,
        alt_provenance: 'imported',
        entity_type: 'country',
        entity_id: id,
        role: 'cover',
      });
      return { success: true, image_url: mirrored, cached: false, mirrored: true };
    }
  }

  if (existing?.curated_image_url)
    return {
      success: true,
      image_url: existing.curated_image_url,
      cached: true,
      source: 'curated',
    };
  if (!force && !existing?.image_flagged && existing?.image_url)
    return { success: true, image_url: existing.image_url, cached: true };

  const key = name.toLowerCase();
  const primaryQuery =
    COUNTRY_KEYWORDS[key] ??
    (capital ? `${capital} ${name} landmark` : `${name} landmark famous place landscape`);
  const queries = [primaryQuery, `${name} landscape`];

  const best = await findBestScoredImage(
    queries,
    (img) => scoreCountryImage(img, name, capital),
    pK,
    uK,
  );

  if (!best || !isAcceptable(best.score)) {
    await supabase
      .from('countries')
      .update({
        image_url: null,
        image_metadata: {
          rejected: true,
          reason: best ? `score ${best.score} < ${MIN_ACCEPTANCE_SCORE}` : 'no candidates',
          updated_at: new Date().toISOString(),
        },
        image_flagged: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    return { success: false, error: `No acceptable image for ${name}`, rejected: true };
  }

  const storedUrl = await storeImageToStorage(
    supabase,
    best.url,
    'country-images',
    'countries',
    id,
  );
  const metadata = {
    thumbnail: best.thumbnail,
    alt: best.alt,
    photographer: best.photographer,
    photographer_url: best.photographer_url,
    source: best.source,
    source_id: best.source_id,
    license: best.license,
    score: best.score,
    stored_locally: storedUrl !== best.url,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from('countries')
    .update({
      image_url: storedUrl,
      image_metadata: metadata,
      image_flagged: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) return { success: false, error: error.message };

  await upsertImageAsset(supabase, {
    url: storedUrl,
    source: 'scraper',
    source_ref: `${best.source}:${best.source_id}`,
    license: best.license ?? null,
    attribution: best.photographer ?? null,
    alt_text: best.alt ?? null,
    alt_provenance: 'imported',
    width: best.width ?? null,
    height: best.height ?? null,
    format: deriveImageFormat(storedUrl) ?? deriveImageFormat(best.url),
    entity_type: 'country',
    entity_id: id,
    role: 'cover',
  });
  return { success: true, image_url: storedUrl, image_metadata: metadata, cached: false };
}

// ---------------------------------------------------------------------------
// Village processing
// ---------------------------------------------------------------------------

async function processVillage(
  supabase: SupabaseClient,
  id: string,
  name: string,
  city: string,
  country: string,
  pK?: string,
  uK?: string,
) {
  const queries = [`${name} ${city} pride gay lgbtq`, `${name} ${city} ${country}`];
  const scoreFn = (img: ImageResult) => scoreVillageImage(img, name, city);

  // Village uses a lower threshold (no shared MIN_ACCEPTANCE_SCORE)
  let best: ImageResult | null = null;
  for (const query of queries) {
    const fetches: Promise<ImageResult[]>[] = [fetchFromWikimedia(query, 600, 300)];
    if (pK) fetches.push(fetchFromPexels(pK, query));
    if (uK) fetches.push(fetchFromUnsplash(uK, query));
    const results = (await Promise.all(fetches)).flat();
    if (!results.length) continue;
    for (const img of results) img.score = scoreFn(img);
    results.sort((a, b) => b.score - a.score);
    if (!best || results[0].score > best.score) best = results[0];
  }

  if (!best) return { success: false, error: `No images for ${name}` };

  const storedUrl = await storeImageToStorage(supabase, best.url, 'village-images', 'villages', id);
  const metadata = {
    thumbnail: best.thumbnail,
    alt: best.alt,
    photographer: best.photographer,
    photographer_url: best.photographer_url,
    source: best.source,
    source_id: best.source_id,
    license: best.license,
    score: best.score,
    stored_locally: storedUrl !== best.url,
    has_queer_content: best.score >= 60,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from('queer_villages')
    .update({
      image_url: storedUrl,
      image_metadata: metadata,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) return { success: false, error: error.message };

  await upsertImageAsset(supabase, {
    url: storedUrl,
    source: 'scraper',
    attribution: best.photographer ?? null,
    license: best.license ?? null,
    entity_type: 'queer_village',
    entity_id: id,
    role: 'cover',
  });
  return { success: true, image_url: storedUrl, image_metadata: metadata };
}

// ---------------------------------------------------------------------------
// Scored stock search (venue) — quality-gated, no longer "first result"
// ---------------------------------------------------------------------------

/**
 * Fetch stock candidates across queries, score each with the shared scorer, and
 * return the best that clears the cover bar. Replaces the old "take the first
 * Pexels/Unsplash URL with no scoring" path that committed birds, logos, and
 * generic stock to venue covers.
 */
async function findBestStockImage(
  queries: string[],
  subject: { name: string; place?: string | null },
  subjectType: 'venue',
  pK?: string,
  uK?: string,
): Promise<ImageResult | null> {
  let best: ImageResult | null = null;
  for (const query of queries) {
    if (!query) continue;
    const fetches: Promise<ImageResult[]>[] = [];
    if (pK) fetches.push(fetchFromPexels(pK, query));
    if (uK) fetches.push(fetchFromUnsplash(uK, query));
    if (!fetches.length) break;

    const results = (await Promise.all(fetches)).flat();
    if (!results.length) continue;

    for (const img of results) {
      img.score = sharedScoreImage({
        alt: img.alt,
        width: img.width,
        height: img.height,
        source: img.source as ImageSource,
        subject: { name: subject.name, country: subject.place ?? undefined },
        subjectType,
      });
    }
    const top = pickBest(results, 'cover');
    // Enforce cover dimensions from the stock API's own width/height — a free
    // gate (no extra fetch) that rejects tiny / portrait images for a cover.
    if (top && !evaluateCover({ width: top.width, height: top.height }, 'cover')) {
      if (!best || top.score > best.score) best = top;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Enrichers (venue, event, personality)
// ---------------------------------------------------------------------------

async function processVenueBatch(
  supabase: SupabaseClient,
  pK: string,
  uK: string,
  limit: number,
  force: boolean,
  dryRun: boolean,
) {
  let q = supabase
    .from('venues')
    .select('id, name, city, country, category')
    .order('updated_at', { ascending: true })
    .limit(limit);
  if (!force) q = q.or('images.is.null,images.eq.{}');
  const { data: rows, error } = await q;
  if (error) throw new Error(error.message);
  if (!rows?.length) return { success: true, updated: 0, message: 'nothing to do' };

  let updated = 0,
    skipped = 0,
    rejected = 0;
  for (const v of rows) {
    const lgbtqQ = `${v.name} LGBTQ ${v.city ?? ''}`.trim();
    const searchQ = [v.name, v.city, v.category].filter(Boolean).join(' ');

    const best = await findBestStockImage(
      [lgbtqQ, searchQ],
      { name: v.name, place: v.city },
      'venue',
      pK || undefined,
      uK || undefined,
    );
    if (!best) {
      rejected++;
      continue;
    }
    if (dryRun) {
      updated++;
      continue;
    }

    const { error: upErr } = await supabase
      .from('venues')
      .update({ images: [best.url], updated_at: new Date().toISOString() })
      .eq('id', v.id);
    if (upErr) {
      console.error(`venue ${v.id}:`, upErr.message);
      skipped++;
    } else {
      updated++;
      await upsertImageAsset(supabase, {
        url: best.url,
        source: 'scraper',
        source_ref: `${best.source}:${best.source_id}`,
        attribution: best.photographer ?? null,
        alt_text: best.alt ?? null,
        alt_provenance: 'imported',
        width: best.width ?? null,
        height: best.height ?? null,
        format: deriveImageFormat(best.url),
        entity_type: 'venue',
        entity_id: v.id,
        role: 'cover',
      });
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { success: true, updated, skipped, rejected, total: rows.length, dry_run: dryRun };
}

async function processPersonalityBatch(
  supabase: SupabaseClient,
  _pK: string,
  limit: number,
  force: boolean,
  dryRun: boolean,
) {
  let q = supabase
    .from('personalities')
    .select('id, name, profession, nationality')
    .order('updated_at', { ascending: true })
    .limit(limit);
  if (!force) q = q.or('image_url.is.null,image_url.eq.');
  const { data: rows, error } = await q;
  if (error) throw new Error(error.message);
  if (!rows?.length) return { success: true, updated: 0, message: 'nothing to do' };

  let updated = 0,
    skipped = 0;
  for (const p of rows) {
    // Wikipedia only: it resolves by the person's name, so the portrait is the
    // actual person. The old Pexels fallback attached a random stock face to a
    // named real individual — actively misleading — so it has been removed; no
    // match now falls through to the initials avatar on the frontend.
    const imageUrl: string | null = await fetchWikipediaImage(p.name);

    if (!imageUrl) {
      skipped++;
      continue;
    }
    if (dryRun) {
      updated++;
      continue;
    }

    const { error: upErr } = await supabase
      .from('personalities')
      .update({ image_url: imageUrl, updated_at: new Date().toISOString() })
      .eq('id', p.id);
    if (upErr) {
      console.error(`personality ${p.id}:`, upErr.message);
      skipped++;
    } else {
      updated++;
      await upsertImageAsset(supabase, {
        url: imageUrl,
        source: 'scraper',
        source_ref: 'wikipedia',
        alt_provenance: 'imported',
        entity_type: 'personality',
        entity_id: p.id,
        role: 'cover',
      });
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return { success: true, updated, skipped, total: rows.length, dry_run: dryRun };
}

// ---------------------------------------------------------------------------
// Batch wrappers for scored entities
// ---------------------------------------------------------------------------

function linkedPlaceName(value: unknown): string {
  const one = Array.isArray(value) ? (value.length === 1 ? value[0] : null) : value;
  return one && typeof one === 'object' && 'name' in one && typeof one.name === 'string'
    ? one.name
    : '';
}

async function processCityBatch(
  supabase: SupabaseClient,
  pK?: string,
  uK?: string,
  force = false,
  limit = 50,
) {
  let q = supabase.from('cities').select('id, name, countries(name)');
  if (!force)
    q = q
      .is('image_url', null)
      .is('curated_image_url', null)
      .or('image_flagged.is.null,image_flagged.eq.false');
  const { data: rows, error } = await q.order('name').limit(limit);
  if (error) throw new Error(error.message);
  if (!rows?.length) return { success: true, message: 'No cities to process', processed: 0 };

  let ok = 0,
    fail = 0;
  for (const row of rows) {
    try {
      const r = await processCity(
        supabase,
        row.id,
        row.name,
        linkedPlaceName(row.countries),
        pK,
        uK,
        force,
      );
      if (r.success) ok++;
      else fail++;
    } catch (e: unknown) {
      fail++;
      console.error(`city ${row.name}:`, (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { success: true, processed: rows.length, ok, fail };
}

async function processCountryBatch(
  supabase: SupabaseClient,
  pK?: string,
  uK?: string,
  force = false,
  limit = 50,
) {
  const q = supabase
    .from('countries')
    .select('id, name, capital, image_url, curated_image_url, image_flagged, image_metadata');
  const { data: loaded, error } = await q.order('name').limit(force ? limit : 300);
  if (error) throw new Error(error.message);
  const rows = force
    ? (loaded ?? [])
    : (loaded ?? [])
        .filter((row) => {
          const metadata = (row.image_metadata ?? {}) as Record<string, unknown>;
          const url = row.curated_image_url || row.image_url;
          return (
            !url ||
            row.image_flagged ||
            (metadata.stored_locally !== true && !url.includes('/storage/v1/object/public/'))
          );
        })
        .slice(0, limit);
  if (!rows?.length) return { success: true, message: 'No countries to process', processed: 0 };

  let ok = 0,
    fail = 0;
  for (const row of rows) {
    try {
      const r = await processCountry(supabase, row.id, row.name, row.capital, pK, uK, force);
      if (r.success) ok++;
      else fail++;
    } catch (e: unknown) {
      fail++;
      console.error(`country ${row.name}:`, (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { success: true, processed: rows.length, ok, fail };
}

async function processVillageBatch(supabase: SupabaseClient, pK?: string, uK?: string, limit = 25) {
  const { data: rows, error } = await supabase
    .from('queer_villages')
    .select('id, name, cities(name), countries(name)')
    .is('image_metadata', null)
    .order('name')
    .limit(limit);
  if (error) throw new Error(error.message);
  if (!rows?.length) return { success: true, message: 'Nothing to process', processed: 0 };

  let ok = 0,
    fail = 0;
  for (const row of rows) {
    try {
      const r = await processVillage(
        supabase,
        row.id,
        row.name,
        linkedPlaceName(row.cities),
        linkedPlaceName(row.countries),
        pK,
        uK,
      );
      if (r.success) ok++;
      else fail++;
    } catch (e: unknown) {
      fail++;
      console.error(`village ${row.name}:`, (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  return { success: true, processed: rows.length, ok, fail };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

type EntityType = 'city' | 'country' | 'village' | 'venue' | 'personality';
const VALID_ENTITY_TYPES: EntityType[] = ['city', 'country', 'village', 'venue', 'personality'];

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const supabase = getServiceClient();
    const auth = await requireAdmin(req, supabase);
    if (auth instanceof Response) return auth;

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    if (body.entity_type === 'event') {
      return errorResponse(
        'Event artwork requires a registered event source. Use event-image-backfill.',
        409,
        req,
      );
    }
    const entityType = body.entity_type as EntityType;

    if (!entityType || !VALID_ENTITY_TYPES.includes(entityType)) {
      return errorResponse(
        `entity_type required, one of: ${VALID_ENTITY_TYPES.join(', ')}`,
        400,
        req,
      );
    }

    const pK = Deno.env.get('PEXELS_API_KEY') ?? '';
    const uK = Deno.env.get('UNSPLASH_ACCESS_KEY') ?? '';
    if (!pK && !uK && entityType !== 'city')
      return errorResponse(
        'No image API keys configured (PEXELS_API_KEY or UNSPLASH_ACCESS_KEY)',
        500,
        req,
      );

    const { batchMode, batchLimit, forceUpdate, dry_run: dryRun } = body;
    const force = forceUpdate === true;
    const dry = dryRun === true;
    const limit = Math.min(batchLimit ?? 50, 200);

    let result: unknown;

    switch (entityType) {
      case 'city':
        if (batchMode) {
          result = await processCityBatch(supabase, pK || undefined, uK || undefined, force, limit);
        } else {
          if (!body.id || !body.name)
            return errorResponse('id and name required for single city', 400, req);
          result = await processCity(
            supabase,
            body.id,
            body.name,
            body.country || '',
            pK || undefined,
            uK || undefined,
            force,
          );
        }
        break;

      case 'country':
        if (batchMode) {
          result = await processCountryBatch(
            supabase,
            pK || undefined,
            uK || undefined,
            force,
            limit,
          );
        } else {
          if (!body.id || !body.name)
            return errorResponse('id and name required for single country', 400, req);
          result = await processCountry(
            supabase,
            body.id,
            body.name,
            body.capital,
            pK || undefined,
            uK || undefined,
            force,
          );
        }
        break;

      case 'village':
        if (batchMode) {
          result = await processVillageBatch(supabase, pK || undefined, uK || undefined, limit);
        } else {
          if (!body.id || !body.name)
            return errorResponse('id and name required for single village', 400, req);
          result = await processVillage(
            supabase,
            body.id,
            body.name,
            body.city || '',
            body.country || '',
            pK || undefined,
            uK || undefined,
          );
        }
        break;

      case 'venue':
        result = await processVenueBatch(supabase, pK, uK, limit, force, dry);
        break;

      case 'personality':
        result = await processPersonalityBatch(supabase, pK, limit, force, dry);
        break;
    }

    const success = (result as { success?: boolean })?.success ?? true;
    return jsonResponse(
      { ...(result as Record<string, unknown>), timestamp: new Date().toISOString() },
      success ? 200 : 400,
      req,
    );
  } catch (e: unknown) {
    console.error('fetch-images error:', e);
    return errorResponse('Internal error', 500, req);
  }
});
