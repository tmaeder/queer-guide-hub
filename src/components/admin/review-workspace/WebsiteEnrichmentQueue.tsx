import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { supabase } from '@/integrations/supabase/client';

const queryKey = ['website-enrichment-review'];

export function WebsiteEnrichmentQueue() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const results = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('content_enrichment_suggestions')
        .select('id, record_type, record_id, field, value, source_url, method, confidence')
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
        .order('id')
        .limit(100);
      if (error) throw error;
      return data;
    },
  });
  const decision = useMutation({
    mutationFn: async (accept: boolean) => {
      const { error } = await supabase.rpc('decide_content_enrichment', {
        p_ids: selected,
        p_accept: accept,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setSelected([]);
      await queryClient.invalidateQueries({ queryKey });
      toast.success('Review recorded');
    },
    onError: () => toast.error('Could not record review'),
  });
  const disabled = selected.length === 0 || decision.isPending;

  return (
    <section>
      <AdminPageHeader
        title="Website enrichment"
        subtitle="Review evidence collected from first-party websites. Approval fills missing fields."
        actions={
          <Button asChild variant="outline">
            <Link to="/admin">Back to Review queue</Link>
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Button disabled={disabled} onClick={() => decision.mutate(true)}>
          Approve selected ({selected.length})
        </Button>
        <Button disabled={disabled} variant="outline" onClick={() => decision.mutate(false)}>
          Reject selected
        </Button>
      </div>
      {results.isPending && <p role="status">Loading suggestions…</p>}
      {results.isError && <p role="alert">Could not load suggestions.</p>}
      {results.data?.length === 0 && <p>No pending suggestions.</p>}
      <ul className="divide-y">
        {results.data?.map((row) => (
          <li className="flex gap-3 py-3" key={row.id}>
            <Checkbox
              id={row.id}
              checked={selected.includes(row.id)}
              disabled={decision.isPending}
              onCheckedChange={(checked) =>
                setSelected((previous) =>
                  checked === true ? [...previous, row.id] : previous.filter((id) => id !== row.id),
                )
              }
            />
            <label htmlFor={row.id} className="min-w-0 break-words text-sm">
              <span className="block font-medium">
                {row.field} ·{' '}
                {typeof row.value === 'string' ? row.value : JSON.stringify(row.value)}
              </span>
              <span className="block text-muted-foreground">
                {row.record_type} · {row.record_id} · {row.method} ·{' '}
                {Math.round(row.confidence * 100)}%
              </span>
              <span className="block text-muted-foreground">{row.source_url}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
