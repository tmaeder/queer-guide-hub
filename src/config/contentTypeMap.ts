import { contentTypeRegistry } from './contentTypes';
import type { ContentTypeConfig } from '@/types/cms';

const GROUPS: Record<string, string[]> = {
  'Places & events': [
    'countries',
    'cities',
    'queer_villages',
    'landmarks',
    'venues',
    'events',
    'hotels',
    'organizations',
  ],
  Competitions: [
    'competitions',
    'competition_editions',
    'competition_entrants',
    'competition_episodes',
    'competition_episode_results',
  ],
  Culture: [
    'cultural_nodes',
    'cultural_sources',
    'cultural_variants',
    'cultural_claims',
    'cultural_edges',
    'cultural_assignments',
  ],
  News: ['news_articles', 'news_sources'],
  Editorial: ['cms_pages', 'guides', 'redirects'],
  Community: ['personalities', 'milestones', 'community_groups', 'feedback'],
  Marketplace: ['marketplace_listings', 'marketplace_brands'],
  'Tags & vocabularies': [
    'unified_tags',
    'taxonomy_terms',
    'amenities',
    'venue_services',
    'event_types',
    'event_amenities',
    'event_services',
    'accessibility_attributes',
    'target_groups',
    'professions',
    'event_categories',
    'news_categories',
    'marketplace_categories',
    'tag_categories',
    'kink_categories',
    'kink_items',
  ],
};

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
  const byTable = new Map(types.map((type) => [type.tableName, type.id]));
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
