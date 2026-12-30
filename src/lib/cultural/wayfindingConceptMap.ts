import type { TransitIconName } from '@/components/transit/transitIconPaths';

export type WayfindingConcept =
  | 'search'
  | 'nearby'
  | 'route'
  | 'saved'
  | 'event'
  | 'community'
  | 'health'
  | 'filter'
  | 'map'
  | 'nightlife'
  | 'history'
  | 'profile'
  | 'alert'
  | 'source'
  | 'share'
  | 'pride'
  | 'consent'
  | 'aftercare';

export const WAYFINDING_CONCEPT_ICON: Readonly<Record<WayfindingConcept, TransitIconName>> = {
  search: 'search',
  nearby: 'near-you',
  route: 'route',
  saved: 'saved',
  event: 'events',
  community: 'community',
  health: 'health',
  filter: 'filter',
  map: 'map',
  nightlife: 'nightlife',
  history: 'library',
  profile: 'profile',
  alert: 'alerts',
  source: 'documents',
  share: 'share',
  pride: 'pride',
  consent: 'consent',
  aftercare: 'aftercare',
};

export function iconForWayfindingConcept(concept: WayfindingConcept): TransitIconName {
  return WAYFINDING_CONCEPT_ICON[concept];
}
