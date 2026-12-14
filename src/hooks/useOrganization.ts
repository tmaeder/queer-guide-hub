import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { untypedFrom } from '@/integrations/supabase/untyped';

// Mirrors the `organizations_roles_known` CHECK. Both are parsed by
// src/lib/__tests__/organizationRoles.test.ts — a value added to one and not
// the other fails that test rather than silently dropping a tab.
export type OrgRole =
  | 'publisher'
  | 'seller'
  | 'venue'
  | 'organizer'
  | 'community'
  | 'support'
  | 'advocacy'
  | 'hotel'
  | 'affiliate_partner'
  | 'brand';

export interface OrgVenueRef {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  image_url: string | null;
  /** Absent on payloads from before the RPC returned it. */
  phone?: string | null;
}

export interface Organization {
  id: string;
  slug: string;
  name: string;
  legal_name: string | null;
  description: string | null;
  editorial_hook: string | null;
  editorial_long: string | null;
  logo_url: string | null;
  cover_image_url: string | null;
  images: string[];
  roles: OrgRole[];
  website: string | null;
  website_domain: string | null;
  email: string | null;
  phone: string | null;
  /** Editor-entered, NULL by default. */
  eligibility?: string | null;
  cost?: string | null;
  social: Record<string, string>;
  tags: string[];
  city_id: string | null;
  country_id: string | null;
  article_count: number;
  product_count: number;
  venue_count: number;
  venues: OrgVenueRef[];
}

// The organizations table + its RPCs were added after the generated Supabase
// types snapshot, so call them through a thin untyped bridge (no `any`).
type RpcResult<T> = { data: T | null; error: { message: string } | null };
const callRpc = <T>(name: string, args: Record<string, unknown>): Promise<RpcResult<T>> =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<RpcResult<T>>)(
    name,
    args,
  );

export function useOrganization(slug: string | undefined) {
  return useQuery({
    queryKey: ['organization', slug],
    enabled: Boolean(slug),
    staleTime: 60_000,
    queryFn: async (): Promise<Organization | null> => {
      const { data, error } = await callRpc<Organization>('get_organization', { p_slug: slug });
      if (error) throw new Error(error.message);
      return data ?? null;
    },
  });
}

/**
 * Machine translations of `organizations.description` (NAS translator,
 * docs/translation.md). Fetched apart from `get_organization` so that
 * SECURITY DEFINER RPC does not have to be restated; the table's own RLS
 * decides who can read it. Only needed off the English locale.
 */
export function useOrganizationDescriptionI18n(orgId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['organization-description-i18n', orgId],
    enabled: Boolean(orgId) && enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Record<string, string> | null> => {
      const { data, error } = await untypedFrom('organizations')
        .select('description_i18n')
        .eq('id', orgId!)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (
        (data as { description_i18n?: Record<string, string> | null } | null)?.description_i18n ??
        null
      );
    },
  });
}

export function useOrganizationArticles(orgId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['organization-articles', orgId],
    enabled: Boolean(orgId) && enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Tables<'news_articles'>[]> => {
      const { data, error } = await callRpc<Tables<'news_articles'>[]>('organization_articles', {
        p_org_id: orgId,
        p_limit: 24,
        p_offset: 0,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export interface OrgListItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  editorial_hook: string | null;
  logo_url: string | null;
  cover_image_url: string | null;
  roles: OrgRole[];
  website_domain: string | null;
  city_id: string | null;
  country_id: string | null;
  founded_at: string | null;
  dissolved_at: string | null;
  tags?: string[];
}

/** List organizations for the directory + the /help support section. */
export function useOrganizationsList(opts: {
  tags?: string[];
  role?: OrgRole;
  q?: string;
  countryId?: string;
  countryCode?: string;
  limit?: number;
  enabled?: boolean;
}) {
  const { role, q, countryId, countryCode, tags = [], limit = 60, enabled = true } = opts;
  return useQuery({
    queryKey: [
      'organizations-list',
      role ?? 'all',
      q ?? '',
      countryId ?? '',
      countryCode ?? '',
      limit,
      tags.join(','),
    ],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<OrgListItem[]> => {
      if (tags.length > 0) {
        const { data, error } = await callRpc<OrgListItem[]>('list_organizations_by_tags', {
          p_tags: tags,
          p_role: role ?? null,
          p_q: q ?? null,
          p_country_id: countryId ?? null,
          p_country_code: countryCode ?? null,
          p_limit: limit,
        });
        if (error) throw new Error(error.message);
        return data ?? [];
      }
      const { data, error } = await callRpc<OrgListItem[]>('list_organizations', {
        p_role: role ?? null,
        p_q: q ?? null,
        p_country_id: countryId ?? null,
        p_country_code: countryCode ?? null,
        p_limit: limit,
        p_offset: 0,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/** Countries for the directory's location filter. ~250 rows, cached for the session. */
export function useOrganizationCountries() {
  return useQuery({
    queryKey: ['organization-countries'],
    staleTime: Infinity,
    queryFn: async (): Promise<{ code: string; name: string }[]> => {
      const { data, error } = await supabase
        .from('countries')
        .select('code, name')
        .is('duplicate_of_id', null)
        .order('name');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export interface TestingSite extends OrgListItem {
  website: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  tags: string[];
  enrichment_status: Record<string, unknown> | null;
}

/**
 * HIV / hepatitis / STI testing sites, optionally near a point.
 *
 * Backed by `list_testing_sites`, which carries its own copy of the
 * safety-gate predicate — it is SECURITY DEFINER, so RLS does not apply and
 * that predicate is the access control. Signed-out callers never see gated
 * rows, which for this dataset means Turkmenistan and Uzbekistan.
 */
export function useTestingSites(opts: {
  countryCode?: string;
  cityId?: string;
  lat?: number;
  lng?: number;
  limit?: number;
  enabled?: boolean;
}) {
  const { countryCode, cityId, lat, lng, limit = 12, enabled = true } = opts;
  return useQuery({
    queryKey: ['testing-sites', countryCode ?? '', cityId ?? '', lat ?? '', lng ?? '', limit],
    enabled,
    staleTime: 300_000,
    queryFn: async (): Promise<TestingSite[]> => {
      const { data, error } = await callRpc<TestingSite[]>('list_testing_sites', {
        p_country_code: countryCode ?? null,
        p_city_id: cityId ?? null,
        p_lat: lat ?? null,
        p_lng: lng ?? null,
        p_limit: limit,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/** Resolve an organization slug from a merchant/website domain (for redirects). */
export function useOrgSlugByDomain(domain: string | undefined) {
  return useQuery({
    queryKey: ['org-slug-by-domain', domain],
    enabled: Boolean(domain),
    staleTime: 300_000,
    queryFn: async (): Promise<string | null> => {
      const table = (
        supabase.from as unknown as (t: string) => {
          select: (cols: string) => {
            eq: (
              c: string,
              v: string,
            ) => { maybeSingle: () => Promise<RpcResult<{ slug: string }>> };
          };
        }
      )('organizations');
      const { data } = await table.select('slug').eq('website_domain', domain!).maybeSingle();
      return data?.slug ?? null;
    },
  });
}
