import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { TransitIcon } from '@/components/transit/TransitIcon';
import type { TransitIconName } from '@/components/transit/transitIconPaths';

interface Proposal {
  id: string;
  node_id: string;
  entity_type: string;
  entity_id: string;
  suggested_placement: string;
  suggestion_reason: string;
  confidence: number;
  cultural_nodes?: { name: string; artifact_kind: string | null } | null;
}

export default function CulturalGraphAdmin() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const nodes = useQuery({
    queryKey: ['admin-cultural-nodes'],
    queryFn: async () => {
      const { data, error } = await untypedFrom('cultural_nodes')
        .select('id,status,artifact_kind,last_verified_at')
        .order('created_at');
      if (error) throw error;
      return data ?? [];
    },
  });
  const proposals = useQuery({
    queryKey: ['admin-cultural-proposals'],
    queryFn: async () => {
      const { data, error } = await untypedFrom('cultural_link_proposals')
        .select(
          'id,node_id,entity_type,entity_id,suggested_placement,suggestion_reason,confidence,cultural_nodes(name,artifact_kind)',
        )
        .eq('status', 'pending')
        .order('confidence', { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as Proposal[];
    },
  });
  const decide = useMutation({
    mutationFn: async ({
      proposal,
      decision,
    }: {
      proposal: Proposal;
      decision: 'approved' | 'rejected';
    }) => {
      if (!user) throw new Error('Admin session required.');
      if (decision === 'approved') {
        const { error: assignmentError } = await untypedFrom('cultural_assignments').insert({
          node_id: proposal.node_id,
          entity_type: proposal.entity_type,
          entity_id: proposal.entity_id,
          placement: proposal.suggested_placement,
          rationale: proposal.suggestion_reason,
          association_kind: proposal.entity_type === 'marketplace' ? 'cultural_reference' : null,
          status: 'approved',
          approved_by: user.id,
          approved_at: new Date().toISOString(),
        });
        if (assignmentError) throw assignmentError;
      }
      const { error } = await untypedFrom('cultural_link_proposals')
        .update({ status: decision, reviewed_by: user.id, reviewed_at: new Date().toISOString() })
        .eq('id', proposal.id)
        .eq('status', 'pending');
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-cultural-proposals'] }),
  });

  const rows = nodes.data ?? [];
  const governance = useQuery({
    queryKey: ['admin-cultural-governance'],
    queryFn: async () => {
      const staleBefore = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
      const [sources, claims, variants, assignments] = await Promise.all([
        untypedFrom('cultural_sources').select('id,url,retrieved_at'),
        untypedFrom('cultural_claims').select('id,status,reviewed_at,source_id'),
        untypedFrom('cultural_variants').select(
          'id,status,region_code,derived_theme,theme_reviewed_at,source_id',
        ),
        untypedFrom('cultural_assignments').select(
          'id,status,entity_type,association_kind,approved_at',
        ),
      ]);
      for (const result of [sources, claims, variants, assignments]) {
        if (result.error) throw result.error;
      }
      return {
        sources: sources.data ?? [],
        claims: claims.data ?? [],
        variants: variants.data ?? [],
        assignments: assignments.data ?? [],
        staleBefore,
      };
    },
  });
  const count = (status: string) => rows.filter((row) => row.status === status).length;
  const kindCount = (kind: string) => rows.filter((row) => row.artifact_kind === kind).length;
  const summaries: ReadonlyArray<readonly [string, number, TransitIconName]> = [
    ['Flags', kindCount('flag'), 'pride'],
    ['Historic symbols', kindCount('historic_symbol'), 'library'],
    ['Hanky codes', kindCount('hanky_code'), 'after-dark'],
    ['Wayfinding', kindCount('wayfinding_concept'), 'map'],
  ];
  const governanceData = governance.data;
  const staleNodes = rows.filter(
    (row) => !row.last_verified_at || row.last_verified_at < (governanceData?.staleBefore ?? ''),
  ).length;
  const unreviewedThemes = (governanceData?.variants ?? []).filter(
    (variant) =>
      variant.status === 'published' &&
      variant.derived_theme &&
      Object.keys(variant.derived_theme as Record<string, unknown>).length > 0 &&
      !variant.theme_reviewed_at,
  ).length;
  const unsourcedDrafts = [
    ...(governanceData?.claims ?? []),
    ...(governanceData?.variants ?? []),
  ].filter((row) => !row.source_id).length;
  const marketplaceMissingKind = (governanceData?.assignments ?? []).filter(
    (assignment) =>
      assignment.entity_type === 'marketplace' &&
      assignment.status === 'approved' &&
      !assignment.association_kind,
  ).length;

  return (
    <div className="flex flex-col gap-6">
      <AdminArchetypeHeader title="Visual Culture Graph" />
      <p className="max-w-reading text-13 text-muted-foreground">
        Review cultural associations, provenance and publication readiness. Suggestions never
        publish automatically.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {summaries.map(([label, value, icon]) => (
          <div key={String(label)} className="rounded-container bg-muted p-4">
            <TransitIcon name={icon} size={28} />
            <p className="mt-4 text-2xs font-bold uppercase tracking-label text-muted-foreground">
              {label}
            </p>
            <p className="font-display text-display">{String(value)}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary">{count('published')} published</Badge>
        <Badge variant="secondary">{count('review')} awaiting review</Badge>
        <Badge variant="secondary">{count('disputed')} disputed</Badge>
      </div>
      <section
        aria-labelledby="culture-governance-heading"
        className="rounded-container bg-muted p-6"
      >
        <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
          Publication gates
        </p>
        <h2 id="culture-governance-heading" className="font-display text-headline">
          Provenance and coverage
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Sources', governanceData?.sources.length ?? 0],
            ['Stale or unverified nodes', staleNodes],
            ['Themes awaiting review', unreviewedThemes],
            ['Unsourced drafts', unsourcedDrafts],
            ['Marketplace links missing kind', marketplaceMissingKind],
            [
              'Regional variants',
              (governanceData?.variants ?? []).filter((variant) => variant.region_code).length,
            ],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-element bg-background p-4">
              <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
                {label}
              </p>
              <p className="mt-2 font-display text-headline">{String(value)}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-13 text-muted-foreground">
          Published variants require a source; historical nodes require an era and verification
          date; derived themes require review; marketplace links require an explicit relationship
          kind.
        </p>
      </section>
      <section
        aria-labelledby="culture-proposals-heading"
        className="rounded-container bg-muted p-6"
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
              Review queue
            </p>
            <h2 id="culture-proposals-heading" className="font-display text-headline">
              Link proposals
            </h2>
          </div>
          <Badge>{proposals.data?.length ?? 0}</Badge>
        </div>
        <div className="mt-6 divide-y divide-border-hairline">
          {(proposals.data ?? []).map((proposal) => (
            <article
              key={proposal.id}
              className="grid gap-4 py-4 md:grid-cols-[1fr_auto] md:items-center"
            >
              <div>
                <h3 className="font-bold">{proposal.cultural_nodes?.name ?? 'Cultural node'}</h3>
                <p className="text-13">{proposal.suggestion_reason}</p>
                <p className="mt-1 text-2xs text-muted-foreground">
                  {proposal.entity_type} · {proposal.suggested_placement} ·{' '}
                  {Math.round(proposal.confidence * 100)}% suggestion confidence
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => decide.mutate({ proposal, decision: 'rejected' })}
                >
                  Reject
                </Button>
                <Button size="sm" onClick={() => decide.mutate({ proposal, decision: 'approved' })}>
                  Approve assignment
                </Button>
              </div>
            </article>
          ))}
          {!proposals.isLoading && !proposals.data?.length && (
            <p className="py-8 text-center text-13 text-muted-foreground">
              No cultural links are waiting for review.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
