export type CulturalArtifactKind = 'flag' | 'historic_symbol' | 'hanky_code' | 'wayfinding_concept';

export type CulturalNodeKind =
  'artifact' | 'person' | 'community' | 'movement' | 'archive' | 'institution';

export type CulturalPlacement =
  'hero' | 'route' | 'chip' | 'rail' | 'map' | 'filter' | 'inline' | 'share';

export type HankySide = 'left' | 'right' | 'both';
export type ViewerContext = 'standard' | 'safe' | 'adult-affirmed';

export interface CulturalTheme {
  surface: string;
  surfaceStrong: string;
  selection: string;
  selectionText: string;
  focus: string;
  chart: readonly string[];
}

export interface CulturalVariant {
  id: string;
  slug: string;
  label: string;
  palette: readonly string[];
  renderSpec: Record<string, unknown>;
  theme: CulturalTheme | null;
  regionCode: string | null;
}

export interface CulturalContextItem {
  assignmentId: string;
  nodeId: string;
  slug: string;
  nodeKind: CulturalNodeKind;
  artifactKind: CulturalArtifactKind | null;
  name: string;
  description: string | null;
  eraLabel: string | null;
  sensitivity: 'standard' | 'adult';
  placement: CulturalPlacement;
  rationale: string;
  themeEligible: boolean;
  variant: CulturalVariant | null;
}

export type CulturalContext = readonly CulturalContextItem[];

export interface CulturalNodeSummary {
  id: string;
  slug: string;
  node_kind: CulturalNodeKind;
  artifact_kind: CulturalArtifactKind | null;
  name: string;
  description: string | null;
  era_label: string | null;
  sensitivity: 'standard' | 'adult';
  status: 'draft' | 'review' | 'published' | 'disputed' | 'retired';
  metadata: Record<string, unknown>;
}

export interface PublicHankySignal {
  id: string;
  variantId: string;
  registryId: string;
  colorName: string;
  side: HankySide;
  regionCode: string | null;
  meaning?: string;
  meaningRegion?: string | null;
  meaningValidFrom?: string | null;
  meaningValidThrough?: string | null;
}
