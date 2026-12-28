import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { isCityBoundaryReview } from './cityBoundaryReview';

interface BoundaryContext {
  assessment:
    | 'near_generalized_boundary'
    | 'interior_disagreement'
    | 'overlapping_polygons'
    | 'stale'
    | 'unavailable';
  source?: string;
  source_version?: string;
  scale?: string;
  edge_distance_m?: number;
  reference_name?: string;
  reference_url?: string;
}

const REFERENCES = new Set([
  'https://docs.geo.admin.ch/access-data/identify-features.html',
  'https://tigerweb.geo.census.gov/tigerwebmain/TIGERweb_restmapservice.html',
  'https://gdz.bkg.bund.de/index.php/default/digitale-geodaten/verwaltungsgebiete.html',
  'https://www.pdok.nl/introductie/-/article/bestuurlijke-gebieden',
]);

export function BoundaryReviewEvidence({
  data,
  loading = false,
}: {
  data?: BoundaryContext | null;
  loading?: boolean;
}) {
  const assessment = data?.assessment;
  const distance =
    typeof data?.edge_distance_m === 'number' &&
    Number.isFinite(data.edge_distance_m) &&
    data.edge_distance_m >= 0
      ? data.edge_distance_m
      : null;
  return (
    <section aria-label="Boundary evidence context" className="space-y-2 bg-muted p-4 text-sm">
      <h3 className="font-semibold">Boundary comparison, not a verified location</h3>
      <p>
        The Natural Earth comparison uses generalized 1:10 million map boundaries. A mismatch is not
        proof that the stored city or administrative region is wrong.
      </p>
      {assessment === 'near_generalized_boundary' && (
        <p className="font-medium">
          Near a generalized boundary. Both map generalization and a genuinely misplaced point are
          possible.
        </p>
      )}
      {assessment === 'interior_disagreement' && (
        <p className="font-medium">
          Farther inside a different generalized polygon. Investigate the mismatch, but do not treat
          this as official containment evidence.
        </p>
      )}
      {assessment === 'overlapping_polygons' && (
        <p className="font-medium">
          Multiple coarse polygons intersect this point; the boundary result is ambiguous.
        </p>
      )}
      {assessment === 'stale' && (
        <p>The point or boundary comparison has changed. Refresh the finding before deciding.</p>
      )}
      {loading && <p role="status">Loading current boundary context…</p>}
      {!loading && (!data || assessment === 'unavailable') && (
        <p>Current boundary context is unavailable.</p>
      )}
      {data?.source === 'natural_earth' && data.source_version && (
        <p className="text-muted-foreground">
          Source: Natural Earth {data.source_version}
          {distance !== null
            ? ` · within ${distance === 0 ? '100' : distance.toLocaleString('en-US')} m of selected polygon edge (rounded up)`
            : ''}
          .
        </p>
      )}
      <p>
        Check the exact public city point against the official municipal or administrative boundary
        and record the source. This context does not resolve the finding or change any review
        requirement.
      </p>
      {data?.reference_url && REFERENCES.has(data.reference_url) && data.reference_name && (
        <a
          className="font-medium text-primary hover:text-primary/80"
          href={data.reference_url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {data.reference_name}
        </a>
      )}
    </section>
  );
}

function CurrentBoundaryContext({ item }: { item: ReviewItem }) {
  const { user } = useAuth();
  const evidence = (item.meta.details as Record<string, unknown>).evidence;
  const query = useQuery({
    queryKey: ['city-boundary-review-context', user?.id, item.id, evidence],
    enabled: !!user?.id && !!item.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_city_boundary_review_context', { p_review_id: item.id })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as BoundaryContext | null;
    },
    staleTime: 0,
    refetchOnMount: 'always',
  });
  return (
    <BoundaryReviewEvidence
      data={query.isError || query.isFetching ? null : query.data}
      loading={query.isFetching}
    />
  );
}

export function CityBoundaryReviewContext({ item }: { item: ReviewItem }) {
  if (!isCityBoundaryReview(item)) return null;
  return <CurrentBoundaryContext item={item} />;
}
