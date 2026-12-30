import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { untypedRpc } from '@/integrations/supabase/untyped';

interface CandidateSide {
  title: string;
  slug: string;
  date: string;
}
interface DuplicateCandidate {
  id: string;
  confidence: number;
  left: CandidateSide;
  right: CandidateSide;
}

export function MilestoneDuplicateReviewPanel() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['milestone-duplicate-candidates', 'pending'],
    queryFn: async () => {
      const { data: rows, error } = await untypedRpc<DuplicateCandidate[]>(
        'list_milestone_duplicate_candidates',
        { p_status: 'pending', p_limit: 200 },
      );
      if (error) throw error;
      return rows ?? [];
    },
  });
  const decide = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: 'confirmed' | 'dismissed' }) => {
      const { error } = await untypedRpc('decide_milestone_duplicate_candidate', {
        p_id: id,
        p_decision: decision,
        p_note: null,
      });
      if (error) throw error;
    },
    onSuccess: (_result, { decision }) => {
      queryClient.invalidateQueries({ queryKey: ['milestone-duplicate-candidates'] });
      queryClient.invalidateQueries({ queryKey: ['milestone-quality-dashboard'] });
      toast({
        title: decision === 'confirmed' ? 'Duplicate confirmed for merge' : 'Candidate dismissed',
      });
    },
    onError: (error: Error) =>
      toast({ title: 'Decision failed', description: error.message, variant: 'destructive' }),
  });

  if (!data?.length) return null;
  return (
    <section className="bg-muted p-4">
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-15 font-semibold">Duplicate review</h2>
        <Badge variant="outline">{data.length} pending</Badge>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {data.map((candidate) => (
          <li key={candidate.id} className="flex items-center gap-4 py-2">
            <Badge variant="outline">{Math.round(candidate.confidence * 100)}%</Badge>
            <div className="min-w-0 flex-1 text-sm">
              <a
                href={`/history/${candidate.left.slug}`}
                target="_blank"
                rel="noreferrer"
                className="font-medium underline underline-offset-2"
              >
                {candidate.left.title}
              </a>
              <span className="text-muted-foreground"> · {candidate.left.date} ↔ </span>
              <a
                href={`/history/${candidate.right.slug}`}
                target="_blank"
                rel="noreferrer"
                className="font-medium underline underline-offset-2"
              >
                {candidate.right.title}
              </a>
              <span className="text-muted-foreground"> · {candidate.right.date}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={decide.isPending}
              onClick={() => decide.mutate({ id: candidate.id, decision: 'confirmed' })}
            >
              <Check size={14} className="mr-1" aria-hidden /> Confirm
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={decide.isPending}
              onClick={() => decide.mutate({ id: candidate.id, decision: 'dismissed' })}
              aria-label="Dismiss duplicate candidate"
            >
              <X size={14} aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
