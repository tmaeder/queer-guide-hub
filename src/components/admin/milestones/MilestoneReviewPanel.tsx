import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, X } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { untypedRpc } from '@/integrations/supabase/untyped';

interface ReviewItem {
  id: string;
  milestone_id: string;
  milestone_title: string;
  milestone_slug: string;
  tier: 'A' | 'B' | 'C';
  field: 'category' | 'link_role' | 'description' | 'duplicate';
  proposed_value: Record<string, string | string[]>;
  confidence: number | null;
  model: string | null;
}

export function MilestoneReviewPanel() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['milestone-reviews', 'open'],
    queryFn: async () => {
      const { data: rows, error } = await untypedRpc<ReviewItem[]>('list_milestone_reviews', {
        p_status: 'open',
        p_limit: 300,
      });
      if (error) throw error;
      return rows ?? [];
    },
  });
  const decide = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error } = await untypedRpc(
        approve ? 'approve_milestone_review' : 'reject_milestone_review',
        { p_id: id, p_note: null },
      );
      if (error) throw error;
    },
    onSuccess: (_result, { approve }) => {
      queryClient.invalidateQueries({ queryKey: ['milestone-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['milestone-quality-dashboard'] });
      toast({ title: approve ? 'Review approved' : 'Review rejected' });
    },
    onError: (error: Error) =>
      toast({ title: 'Review failed', description: error.message, variant: 'destructive' }),
  });

  if (!data?.length) return null;
  return (
    <section className="bg-muted p-4">
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-15 font-semibold">Quality review queue</h2>
        <Badge variant="outline">{data.length} open</Badge>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {data.map((item) => (
          <li key={item.id} className="flex items-center gap-4 py-2">
            <Badge variant="outline">Tier {item.tier}</Badge>
            <div className="min-w-0 flex-1">
              <a
                href={`/history/${item.milestone_slug}`}
                target="_blank"
                rel="noreferrer"
                className="truncate text-sm font-medium underline underline-offset-2"
              >
                {item.milestone_title}
              </a>
              <p className="m-0 truncate text-13 text-muted-foreground">
                {item.field}:{' '}
                {item.proposed_value.value ??
                  item.proposed_value.suggested_role ??
                  (Array.isArray(item.proposed_value.issues)
                    ? item.proposed_value.issues.join(', ')
                    : 'review')}
                {item.confidence != null ? ` · ${Math.round(item.confidence * 100)}%` : ''}
              </p>
            </div>
            {item.field === 'description' ? (
              <Button variant="outline" size="sm" asChild>
                <a href={`/admin/content/milestones?edit=${item.milestone_id}`}>
                  <Pencil size={14} className="mr-1" aria-hidden /> Edit
                </a>
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: item.id, approve: true })}
              >
                <Check size={14} className="mr-1" aria-hidden /> Approve
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={decide.isPending}
              onClick={() => decide.mutate({ id: item.id, approve: false })}
              aria-label={`Reject ${item.field} proposal`}
            >
              <X size={14} aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
