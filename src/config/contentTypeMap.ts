import { hiddenTaxonomies, TAXONOMY_CATALOG } from './taxonomyCatalog';
import { contentTypeRegistry } from './contentTypes';
import type { ContentTypeConfig } from '@/types/cms';

export const navigableContentTypes = Object.values(contentTypeRegistry).filter(
  ({ id }) =>
    !hiddenTaxonomies.has(id) &&
    !['feedback', 'cultural_edges', 'cultural_assignments'].includes(id),
);

// The map retains references. The menu groups vocabularies and publisher profiles under their own tools.
export const menuContentTypes = navigableContentTypes.filter(
  ({ id }) =>
    id !== 'news_sources' &&
    (id === 'unified_tags' || !TAXONOMY_CATALOG.some((term) => term.id === id)),
);

const GROUPS: Record<string, string[]> = {
  'Places & geography': [
    'countries',
    'cities',
    'queer_villages',
    'landmarks',
    'venues',
    'hotels',
    'amenities',
    'venue_services',
    'accessibility_attributes',
  ],
  Events: [
    'events',
    'tours',
    'cruises',
    'retreats',
    'festival_events',
    'festivals',
    'event_types',
    'event_categories',
    'event_amenities',
    'event_services',
  ],
  'People & community': [
    'personalities',
    'organizations',
    'community_groups',
    'feedback',
    'professions',
    'target_groups',
  ],
  'Editorial & news': [
    'news_articles',
    'news_sources',
    'guides',
    'cms_pages',
    'redirects',
    'news_categories',
  ],
  'Culture & history': [
    'milestones',
    'cultural_nodes',
    'cultural_sources',
    'cultural_variants',
    'cultural_claims',
    'cultural_edges',
    'cultural_assignments',
  ],
  Competitions: [
    'competitions',
    'competition_editions',
    'competition_entrants',
    'competition_episodes',
    'competition_episode_results',
  ],
  Marketplace: ['marketplace_listings', 'marketplace_brands', 'marketplace_categories'],
  'Tags & classifications': [
    'unified_tags',
    'tag_categories',
    'taxonomy_terms',
    'kink_categories',
    'kink_items',
  ],
};

const typeOrder = Object.values(GROUPS).flat();

export function getContentTypeOrder(id: string): number {
  const index = typeOrder.indexOf(id);
  return index < 0 ? typeOrder.length : index;
}

export function getContentTypeGroup(id: string): string {
  return Object.entries(GROUPS).find(([, ids]) => ids.includes(id))?.[0] ?? 'Other content';
}

export interface ContentTypeRelationship {
  id: string;
  source: string;
  target: string;
  label: string;
}

/** Edges describe the editor's configured choices, not row counts or nightly snapshots. */
export function getContentTypeRelationships(
  types: ContentTypeConfig[] = Object.values(contentTypeRegistry),
): ContentTypeRelationship[] {
  const byTable = new Map(
    types.filter((type) => !type.editorContentType).map((type) => [type.tableName, type.id]),
  );
  const aliases: Record<string, string> = {
    cms_competition_entrants: 'competition_entrants',
    cms_competition_episodes: 'competition_episodes',
  };
  const visible = new Set(types.map((type) => type.id));
  return types.flatMap((type) =>
    type.fields.flatMap((field) => {
      const table = field.dynamicOptions?.table;
      const target = table && (byTable.get(table) ?? aliases[table]);
      return target && visible.has(target)
        ? [
            {
              id: `${type.id}:${field.name}:${target}`,
              source: type.id,
              target,
              label: field.label,
            },
          ]
        : [];
    }),
  );
}
