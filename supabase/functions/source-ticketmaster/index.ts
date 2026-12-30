import {
  getServiceClient,
  jsonResponse,
  errorResponse,
  corsResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts';
import { withCircuitBreaker } from '../_shared/circuit-breaker.ts';
import type {
  SourceAdapter,
  RawItem,
  NormalizedItem,
  AdapterConfig,
} from '../_shared/source-adapter.ts';
import {
  writeToStaging,
  MissingCredentialsError,
  skippedResponse,
} from '../_shared/source-adapter.ts';
import { withErrorReporting } from '../_shared/report-api-error.ts';
import { prefilterEvents, ticketmasterPrefilterFields } from '../_shared/event-prefilter.ts';

// ============================================================
// Source: Ticketmaster Discovery API
// Replaces: import-ticketmaster-events
// ============================================================

const TM_BASE = 'https://app.ticketmaster.com/discovery/v2/events.json';

const ticketmasterAdapter: SourceAdapter = {
  name: 'ticketmaster',
  entityType: 'event',

  async fetch(config: AdapterConfig): Promise<RawItem[]> {
    const apiKey = config.apiKey || Deno.env.get('TICKETMASTER_API_KEY');
    if (!apiKey) throw new MissingCredentialsError('TICKETMASTER_API_KEY');

    const supabase = getServiceClient();
    const keywords = (config.filters?.keywords as string[]) || ['lgbtq', 'pride', 'drag', 'queer'];
    const countryCode = (config.filters?.countryCode as string) || 'US';
    const limit = config.batchSize || 50;
    const allItems: RawItem[] = [];

    for (const keyword of keywords) {
      try {
        const items = await withCircuitBreaker(supabase, 'ticketmaster', async () => {
          const params = new URLSearchParams({
            apikey: apiKey,
            keyword,
            countryCode,
            size: String(limit),
            sort: 'date,asc',
          });
          const res = await fetch(`${TM_BASE}?${params}`);
          if (!res.ok) throw new Error(`Ticketmaster API ${res.status}`);
          const json = await res.json();
          return json._embedded?.events || [];
        });
        for (const event of items) {
          // A missing upstream identity must not create a new event on every run.
          if (!event.id) continue;
          allItems.push({ sourceId: String(event.id), data: event });
        }
        await new Promise((r) => setTimeout(r, 200));
      } catch (e) {
        console.error(`Ticketmaster error for "${keyword}":`, (e as Error).message);
      }
    }

    const seen = new Set<string>();
    return allItems.filter((item) => {
      if (seen.has(item.sourceId)) return false;
      seen.add(item.sourceId);
      return true;
    });
  },

  normalize(raw: RawItem): NormalizedItem {
    const d = raw.data;
    const venue =
      ((d._embedded as Record<string, unknown[]>)?.venues as Record<string, unknown>[])?.[0] || {};
    const prices = (d.priceRanges as Array<Record<string, number>>)?.[0];
    const img = (d.images as Array<Record<string, unknown>>)?.[0];
    return {
      entityType: 'event',
      sourceId: raw.sourceId,
      sourceName: 'ticketmaster',
      name: String(d.name || ''),
      description: String(d.info || d.pleaseNote || ''),
      location: {
        lat: Number((venue.location as Record<string, string>)?.latitude) || undefined,
        lng: Number((venue.location as Record<string, string>)?.longitude) || undefined,
        address: String((venue.address as Record<string, string>)?.line1 || ''),
        city: String((venue.city as Record<string, string>)?.name || ''),
        country: String((venue.country as Record<string, string>)?.name || ''),
        country_code: String((venue.country as Record<string, string>)?.countryCode || ''),
        state: String(
          (venue.state as Record<string, string>)?.name ||
            (venue.state as Record<string, string>)?.stateCode ||
            '',
        ),
        postal_code: String(venue.postalCode || ''),
        timezone: String(venue.timezone || ''),
      },
      dates: {
        start: (d.dates as Record<string, Record<string, string>>)?.start?.dateTime || null,
        end: (d.dates as Record<string, Record<string, string>>)?.end?.dateTime || null,
      },
      urls: d.url ? [String(d.url)] : [],
      images: img ? [String(img.url)] : [],
      tags: ['lgbtq', 'event'],
      // Top level, where commit_event_staging_item reads it. The metadata copy below
      // is kept for existing readers; it was the ONLY copy until 2027-05-02, which is
      // why 417 of these events reached the table with no venue name at all.
      venue_name: venue.name ? String(venue.name) : undefined,
      metadata: {
        ticketmaster_id: raw.sourceId,
        event_type: mapTmType(d.classifications as Array<Record<string, Record<string, string>>>),
        price_min: prices?.min,
        price_max: prices?.max,
        venue_name: venue.name,
        age_restriction: (d.ageRestrictions as Record<string, unknown>)?.legalAgeEnforced
          ? '18+'
          : null,
      },
    };
  },
  getSourceId(raw: RawItem): string {
    return raw.sourceId;
  },
};

function mapTmType(
  classifications: Array<Record<string, Record<string, string>>> | undefined,
): string {
  const segment = classifications?.[0]?.segment?.name?.toLowerCase();
  // Values must be legal events.event_type (events_event_type_check). 'screening' and
  // 'event' were not, so every row carrying them was rejected at commit.
  const map: Record<string, string> = {
    music: 'concert',
    sports: 'sports',
    arts: 'theater',
    film: 'film',
  };
  return map[segment || ''] || 'other';
}

Deno.serve(
  withErrorReporting('source-ticketmaster', async (req) => {
    if (req.method === 'OPTIONS') return corsResponse(req);
    const _auth = await requireInternalOrAdmin(req, getServiceClient());
    if (_auth instanceof Response) return _auth;
    const supabase = getServiceClient();
    try {
      const body = await req.json().catch(() => ({}));
      const config: AdapterConfig = {
        batchSize: body.limit || body.batch_size || 50,
        filters: { keywords: body.keywords, countryCode: body.countryCode },
        apiKey: Deno.env.get('TICKETMASTER_API_KEY'),
        dryRun: body.dry_run || false,
        pipelineRunId: body.pipeline_run_id,
        nodeId: body.node_id,
      };
      const rawItems = await ticketmasterAdapter.fetch(config);
      // LGBTQ+ prefilter (default ON): the Discovery keyword search fuzzy-matches
      // far beyond the queried terms — measured 10,605 staged rows/30d of which 13
      // survived the review-gate LLM verdict. The upstream request already sends
      // the keyword param (nothing stricter exists API-side), so the gate is
      // client-side: drop events whose own text carries no LGBTQ+ signal BEFORE
      // they cost staging + validate + dedup + LLM enrichment.
      const prefilterOn = body.prefilter !== false;
      const keywordOverride = Array.isArray(body.prefilter_keywords)
        ? (body.prefilter_keywords as string[])
        : undefined;
      const { kept, fetched, dropped } = prefilterOn
        ? prefilterEvents(rawItems, {
            keywords: keywordOverride,
            fields: ticketmasterPrefilterFields,
          })
        : { kept: rawItems, fetched: rawItems.length, dropped: 0 };
      const prefilter = { enabled: prefilterOn, fetched, kept: kept.length, dropped };
      if (prefilterOn)
        console.log(
          `source-ticketmaster prefilter: fetched=${fetched} kept=${kept.length} dropped=${dropped}`,
        );
      if (config.dryRun)
        return jsonResponse(
          { success: true, items: kept.length, prefilter, dry_run: true },
          200,
          req,
        );
      const written = await writeToStaging(supabase, ticketmasterAdapter, kept, {
        ...config,
        targetTable: 'events',
      });
      return jsonResponse(
        {
          success: true,
          items: written,
          items_total: fetched,
          items_processed: written,
          items_succeeded: written,
          items_failed: 0,
          prefilter,
        },
        200,
        req,
      );
    } catch (error) {
      if (error instanceof MissingCredentialsError) {
        return jsonResponse(skippedResponse('missing_credentials', error.missing), 200, req);
      }
      return errorResponse((error as Error).message, 500, req);
    }
  }),
);
