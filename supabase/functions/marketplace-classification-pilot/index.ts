import { normalizeSourceContext } from '../_shared/marketplace-source-context.ts'
import {
  getCorsHeaders,
  getServiceClient,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts'
import {
  CF_TAXONOMY_MODEL,
  classifyMarketplaceTaxonomy,
} from '../_shared/marketplace-taxonomy-model.ts'
import {
  CF_RELEVANCE_DEFAULT_MODEL,
  validateMarketplaceRelevance,
} from '../_shared/marketplace-relevance-model.ts'
import { callTypeSafe } from '../_shared/marketplace-typesafe.ts'
import { createPilotHandler } from './handler.ts'

Deno.serve(createPilotHandler({
  authorize: async (req) => {
    const auth = await requireInternalOrAdmin(req, getServiceClient())
    return auth instanceof Response ? auth : null
  },
  loadListings: async (ids) => {
    // SELECT only, explicit IDs only. Never call a claim/queue RPC.
    const { data, error } = await getServiceClient().from('marketplace_listings')
      .select('id,title,description,brand,subcategory').in('id', ids)
    if (error) throw new Error('Could not load listings')
    const { data: sources, error: sourceError } = await getServiceClient().from(
      'marketplace_listing_sources',
    )
      .select(
        'listing_id,source_slug,source_url,product_type:raw->>product_type,tags:raw->tags,is_primary',
      )
      .in('listing_id', ids).order('is_primary', { ascending: false, nullsFirst: false })
      .order('source_slug').order('id')
    if (sourceError) throw new Error('Could not load product sources')
    return (data ?? []).map((row) => ({
      ...row,
      source_context: normalizeSourceContext(
        (sources ?? []).filter((source) => source.listing_id === row.id).slice(0, 3),
      ),
    }))
  },
  enabled: () =>
    Deno.env.get('TYPESAFE_MARKETPLACE_PILOT_ENABLED') === 'true' &&
    !!(Deno.env.get('TYPESAFE_API_KEY') || Deno.env.get('JEV_API_KEY')) &&
    !!(Deno.env.get('CF_ACCOUNT_ID') || Deno.env.get('CLOUDFLARE_ACCOUNT_ID')) &&
    !!(Deno.env.get('CF_AI_API_TOKEN') || Deno.env.get('CLOUDFLARE_API_TOKEN')),
  currentModels: {
    taxonomy: CF_TAXONOMY_MODEL,
    relevance: Deno.env.get('CF_AI_MODEL') || CF_RELEVANCE_DEFAULT_MODEL,
  },
  model: Deno.env.get('TYPESAFE_MODEL') || undefined,
  classifyTaxonomy: classifyMarketplaceTaxonomy,
  classifyRelevance: validateMarketplaceRelevance,
  classifyTypeSafe: (request) =>
    callTypeSafe(request, Deno.env.get('TYPESAFE_API_KEY') || Deno.env.get('JEV_API_KEY') || ''),
  headers: getCorsHeaders,
}))
