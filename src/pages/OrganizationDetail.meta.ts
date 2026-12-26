import type { EntityMeta } from '@/components/entity/entityDescriptor';
import { organizationMeta } from '@/lib/organizationMeta';
import { spotPath } from '@/lib/spotsUrl';
import type { Organization } from '@/hooks/useOrganization';

/** SEO meta + Organization JSON-LD, from the builder the edge uses too. */
export function buildOrgMeta(org: Organization): EntityMeta {
  const canonicalPath = spotPath('organization', org.slug);
  return { ...organizationMeta(org, canonicalPath), canonicalPath };
}
