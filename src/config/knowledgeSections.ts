import { knowledgeFormat } from '@/lib/knowledge/indexPolicy';
export type KnowledgeSectionId =
  | 'identity'
  | 'sex-relationships'
  | 'health'
  | 'culture'
  | 'personalities'
  | 'history'
  | 'days'
  | 'rights'
  | 'safety'
  | 'places';

export interface KnowledgeSection {
  id: KnowledgeSectionId;
  to: string;
  icon: 'profile' | 'consent' | 'health' | 'community' | 'hours' | 'events' | 'march' | 'alerts';
  label: string;
  description: string;
  categories: readonly string[];
}

/** Reader sections reuse the stored taxonomy, which also serves tagging and age gates. */
export const KNOWLEDGE_SECTIONS: readonly KnowledgeSection[] = [
  {
    id: 'places',
    to: '/knowledge/places',
    icon: 'community',
    label: 'Places',
    description: 'Countries, cities and queer villages, organized by location.',
    categories: [],
  },
  {
    id: 'identity',
    to: '/knowledge/identity',
    icon: 'profile',
    label: 'Identity',
    description: 'Orientation, gender, intersex experiences and finding language that fits.',
    categories: [
      'identity',
      'sexual-orientation',
      'gender-identity',
      'intersex-bodies',
      'questioning-labels',
      'expression-presentation',
    ],
  },
  {
    id: 'sex-relationships',
    to: '/tags/sex-relationships',
    icon: 'consent',
    label: 'Sex & relationships',
    description: 'Intimacy, dating, family, relationship agreements and consensual play.',
    categories: [
      'sex-kink',
      'practices-play',
      'bdsm-power-exchange',
      'fetishes-interests',
      'gear-aesthetics',
      'kink-community',
      'sex-positions',
      'relationships-family',
      'dating-connection',
      'relationship-structures',
      'marriage-partnership',
      'family-chosen-family',
    ],
  },
  {
    id: 'health',
    to: '/tags/health',
    icon: 'health',
    label: 'Health',
    description: 'Sexual and mental health, gender-affirming care, substances and recovery.',
    categories: [
      'health',
      'sexual-health',
      'mental-health',
      'trans-health',
      'physical-reproductive',
      'substances-harm-reduction',
    ],
  },
  {
    id: 'culture',
    to: '/knowledge/culture-community',
    icon: 'community',
    label: 'Culture & community',
    description: 'Language, drag, arts, flags, scenes, belief and queer thought.',
    categories: [
      'culture-community',
      'slang-terminology',
      'drag-performance',
      'subcultures',
      'media-film-music',
      'art-literature-zines',
      'symbols-flags',
      'sports-recreation',
      'religion-belief',
      'theory-scholarship',
      'places-scene',
      'venues-nightlife',
      'safe-spaces',
      'vibe-crowd',
      'audiences',
      'events-scene',
      'accommodation',
      'travel-destinations',
    ],
  },
  {
    id: 'personalities',
    to: '/personalities',
    icon: 'profile',
    label: 'Personalities',
    description:
      'Activists, artists, performers, scientists and other people who shaped queer life.',
    categories: ['figures-icons'],
  },
  {
    id: 'history',
    to: '/history',
    icon: 'hours',
    label: 'History',
    description: 'Movements, turning points and the stories behind LGBTQ+ life worldwide.',
    categories: ['history-rights', 'movements-milestones'],
  },
  {
    id: 'days',
    to: '/days',
    icon: 'events',
    label: 'Awareness days',
    description: 'Visibility, remembrance and health awareness throughout the year.',
    categories: [],
  },
  {
    id: 'rights',
    to: '/knowledge/rights-society',
    icon: 'march',
    label: 'Rights & society',
    description: 'Rights by country, legal concepts, activism, work and education.',
    categories: ['legal-rights', 'political-activism', 'workplace-education-policy'],
  },
  {
    id: 'safety',
    to: '/knowledge/safety-support',
    icon: 'alerts',
    label: 'Safety & support',
    description: 'Consent, boundaries, violence prevention, digital safety and finding support.',
    categories: [
      'safety-consent',
      'consent-negotiation',
      'safer-sex',
      'violence-hate',
      'physical-digital-safety',
      'support-services',
    ],
  },
];

export function knowledgeSectionForCategory(slug: string | null | undefined) {
  return KNOWLEDGE_SECTIONS.find((section) => section.categories.includes(slug ?? ''));
}

export function knowledgeSectionForTag(tag: {
  categories?: readonly { slug?: string; is_primary: boolean }[];
}) {
  const primary = tag.categories?.find((category) => category.is_primary) ?? tag.categories?.[0];
  return knowledgeSectionForCategory(primary?.slug);
}

export function isPublishedKnowledgeEntry(tag: {
  slug?: string;
  publication_role?: string | null;
  knowledge_published_at?: string | null;
  verification_status?: string | null;
  status?: string;
  restoration_review_required?: boolean;
  entity_kind?: string | null;
}) {
  return (
    (tag.publication_role === 'article' ||
      (tag.publication_role === 'utility' &&
        Boolean(tag.knowledge_published_at) &&
        ['reviewed', 'locked'].includes(tag.verification_status ?? ''))) &&
    (!tag.status || tag.status === 'active') &&
    !tag.restoration_review_required &&
    tag.entity_kind !== 'person' &&
    tag.entity_kind !== 'place'
  );
}

export function isKnowledgeArticle(tag: Parameters<typeof isPublishedKnowledgeEntry>[0]) {
  return knowledgeFormat(tag.slug ?? '') !== 'hidden' && isPublishedKnowledgeEntry(tag);
}
