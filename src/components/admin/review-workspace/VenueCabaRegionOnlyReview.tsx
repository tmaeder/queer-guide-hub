import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';

interface CabaContext {
  venue_id: string;
  name: string;
  city: string;
  state: string;
  next_state: string;
  address: string;
  postal_code: string;
  official_url: string;
  fingerprint: string;
}

function Form({
  reviewId,
  context,
  onCancel,
  onSaved,
}: {
  reviewId: string;
  context: CabaContext;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const client = useQueryClient();
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      const { data, error } = await untypedSupabase.rpc('save_caba_region_review', {
        p_review_id: reviewId,
        p_expected_fingerprint: context.fingerprint,
        p_source_url: context.official_url,
        p_source_note: note.trim(),
        p_confirmed: confirmed,
      });
      if (error) throw new Error(error.message);
      if (!data) throw new Error('No state correction was returned. Reload before retrying.');
      return data;
    },
    onSuccess: () => {
      for (const key of [
        'review-context',
        'review-case-details',
        'admin-review-item',
        'admin-review',
        'admin-review-summary',
      ])
        void client.invalidateQueries({
          queryKey: [key],
          refetchType: key === 'admin-review' ? 'none' : 'active',
        });
      onSaved();
    },
  });
  return (
    <div className="space-y-4">
      <p>
        {context.name} · {context.address} · {context.city}
      </p>
      <p>
        State: {context.state} → {context.next_state}
      </p>
      <p>Postal code {context.postal_code} stays unchanged and has not been verified here.</p>
      <p>
        Verify the exact business and street in the autonomous city of Buenos Aires:{' '}
        <a href={context.official_url} target="_blank" rel="noopener noreferrer">
          Open official venue source
        </a>
      </p>
      <label htmlFor={`${id}-note`} className="flex flex-col gap-2 text-sm">
        What the official source verifies
        <Textarea
          id={`${id}-note`}
          value={note}
          maxLength={2000}
          onChange={(e) => {
            setNote(e.target.value);
            setConfirmed(false);
          }}
        />
      </label>
      <label htmlFor={`${id}-confirm`} className="flex items-start gap-2 text-sm">
        <Checkbox
          id={`${id}-confirm`}
          checked={confirmed}
          onCheckedChange={(value) => setConfirmed(value === true)}
        />
        I verified this exact business address in CABA and intend to correct only its state label.
      </label>
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!confirmed || note.trim().length < 20 || save.isPending}
          onClick={() => save.mutate()}
        >
          Save state only
        </Button>
        <Button variant="outline" disabled={save.isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function VenueCabaRegionOnlyReview({
  item,
  onEditingChange,
}: {
  item: ReviewItem;
  onEditingChange?: (editing: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['caba-region-only-context', user?.id, item.id],
    enabled: open && !!user?.id,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('get_caba_region_review_context', { p_review_id: item.id })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as CabaContext | null;
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    if (!open) return;
    onEditingChange?.(true);
    return () => onEditingChange?.(false);
  }, [open, onEditingChange]);
  return (
    <section aria-label="CABA state-only correction" className="space-y-2 text-sm">
      {saved ? (
        <p role="status">
          State saved. Normal review will re-evaluate the finding and any remaining issues.
        </p>
      ) : !open ? (
        <Button variant="outline" onClick={() => setOpen(true)}>
          Correct CABA state only
        </Button>
      ) : query.isLoading ? (
        <p role="status">Loading current review and source identity…</p>
      ) : query.isError || !query.data ? (
        <>
          <p role="alert">State-only correction is unavailable. Reload or use separate review.</p>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close correction
          </Button>
        </>
      ) : (
        <Form
          key={`${item.id}:${query.data.fingerprint}`}
          reviewId={item.id}
          context={query.data}
          onCancel={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            setSaved(true);
          }}
        />
      )}
    </section>
  );
}
