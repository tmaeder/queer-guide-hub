import { cleanTitle } from '../utils/htmlDecode';
import { descriptionSummary } from './descriptionText';
import { withSiteNameMax } from './siteTitle';
import { socialSameAs } from './social/registry';

/**
 * Search metadata of an organisation page. The edge (functions/_lib/detail.ts)
 * and the app (OrganizationDetail.meta.ts) both build it here, so a crawler
 * reads the same title, description and Organization block before and after
 * JavaScript runs.
 */
export interface OrganizationMetaSource {
  name: string;
  description?: string | null;
  editorial_hook?: string | null;
  editorial_long?: string | null;
  logo_url?: string | null;
  cover_image_url?: string | null;
  images?: string[] | null;
  website?: string | null;
  social?: Record<string, unknown> | null;
  founded_at?: string | null;
  address?: string | null;
  state?: string | null;
  postal_code?: string | null;
}

const SITE_ORIGIN = 'https://queer.guide';
const MAX_TITLE = 60;
const MAX_DESCRIPTION = 155;

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text
    .slice(0, max - 1)
    .replace(/\s+\S*$/, '')
    .trimEnd()}…`;
}

function webUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** @param path canonical path of the page, e.g. /organizations/act-up */
export function organizationMeta(org: OrganizationMetaSource, path: string) {
  const text = descriptionSummary(org.editorial_long || org.description);
  const website = webUrl(org.website);
  // `url` is this page. The organisation's own site is a sameAs, so the block
  // names one URL whoever renders it.
  const sameAs = [...new Set([...(website ? [website] : []), ...socialSameAs(org.social)])];

  return {
    title: withSiteNameMax(org.name, MAX_TITLE),
    description: clip(
      cleanTitle(org.editorial_hook ?? '') || text || `${org.name} on Queer Guide.`,
      MAX_DESCRIPTION,
    ),
    ogImage: org.cover_image_url || org.logo_url || org.images?.[0] || undefined,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: org.name,
      url: `${SITE_ORIGIN}${path}`,
      ...(text ? { description: text } : {}),
      ...(org.logo_url ? { logo: org.logo_url } : {}),
      ...(sameAs.length ? { sameAs } : {}),
      ...(org.founded_at ? { foundingDate: org.founded_at.slice(0, 10) } : {}),
      ...(org.address
        ? {
            address: {
              '@type': 'PostalAddress',
              streetAddress: org.address,
              ...(org.state ? { addressRegion: org.state } : {}),
              ...(org.postal_code ? { postalCode: org.postal_code } : {}),
            },
          }
        : {}),
    } as Record<string, unknown>,
  };
}
