import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type VenueSide = {
  id: string;
  name: string;
  city: string | null;
  postal_code: string | null;
  address: string;
  phone: string;
};
type PairPreview = {
  revision: string;
  existing_review_id: string | null;
  keep: VenueSide;
  drop: VenueSide;
};

const knownErrors = [
  'Admin only',
  'Choose two distinct venues',
  'Selected pair unavailable',
  'Selected pair unavailable for public venue review',
  'Selected drop venue has existing aliases or an active slug conflicts with a redirect',
  'Exact public business identity is not established',
  'This pair already has a reviewed decision',
  'Selected venue records or source receipts changed; refresh preflight',
  'Confirm shared business identity and provide a public HTTPS source and evidence note',
  'Review pair changed; refresh preflight',
];
const errorText = (error: unknown) => {
  const message = (error as { message?: string } | null)?.message ?? '';
  return knownErrors.includes(message)
    ? message
    : 'Could not prepare the venue pair. Refresh and retry.';
};

export function ManualVenuePairDialog({
  venueIds,
  onClose,
}: {
  venueIds: [string, string];
  onClose: () => void;
}) {
  const formId = useId();
  const [keepId, setKeepId] = useState(venueIds[0]);
  const dropId = venueIds[0] === keepId ? venueIds[1] : venueIds[0];
  const [sourceUrl, setSourceUrl] = useState('');
  const [evidence, setEvidence] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resultId, setResultId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: ['manual-venue-proposal', keepId, dropId],
    queryFn: async () => {
      const { data, error } = await untypedRpc('admin_venue_pair_proposal_preview', {
        p_keep_id: keepId,
        p_drop_id: dropId,
      });
      if (error) throw error;
      return data as PairPreview;
    },
    retry: false,
    staleTime: 0,
  });
  const reviewId = resultId ?? preview.data?.existing_review_id;
  const submit = async () => {
    if (!preview.isSuccess || preview.isFetching || !confirmed || saving || reviewId) return;
    setSaving(true);
    setError(null);
    try {
      const { data, error } = await untypedRpc('admin_submit_venue_pair_proposal', {
        p_keep_id: keepId,
        p_drop_id: dropId,
        p_revision: preview.data.revision,
        p_source_url: sourceUrl.trim(),
        p_evidence_note: evidence.trim(),
        p_confirm: confirmed,
      });
      if (error) throw error;
      const id = (data as { review_id?: string } | null)?.review_id;
      if (!id) throw new Error('Missing review id');
      setResultId(id);
      void queryClient.invalidateQueries({ queryKey: ['admin-review'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-review-summary'] });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Propose a venue duplicate</DialogTitle>
          <DialogDescription>
            Submit exactly one verified public business pair for individual duplicate review. No
            records are merged here.
          </DialogDescription>
        </DialogHeader>
        {preview.isPending && <p role="status">Checking the selected venue pair…</p>}
        {preview.isError && <p role="alert">{errorText(preview.error)}</p>}
        {preview.data && (
          <div className="space-y-2 text-sm">
            {(
              [
                ['Keep in review', preview.data.keep],
                ['Other record', preview.data.drop],
              ] as const
            ).map(([label, side]) => (
              <section key={side.id} className="space-y-1">
                <h3 className="font-semibold">
                  {label}: {side.name}
                </h3>
                <p>
                  {side.address} · {side.postal_code ?? 'No postcode'} · {side.city ?? 'No city'}
                </p>
                <p>{side.phone}</p>
              </section>
            ))}
          </div>
        )}
        {!reviewId && (
          <Button
            variant="outline"
            disabled={saving || preview.isFetching}
            onClick={() => {
              setKeepId(dropId);
              setConfirmed(false);
              setError(null);
            }}
          >
            Swap proposed keeper
          </Button>
        )}
        {reviewId ? (
          <div className="space-y-2" role="status">
            <p>
              {resultId
                ? 'Pair submitted for human review. No venue changed.'
                : 'An open review already exists for this pair.'}
            </p>
            <Button asChild>
              <a href={`/admin?selected=dedup-review:${reviewId}`}>Open duplicate review</a>
            </Button>
          </div>
        ) : (
          preview.isSuccess && (
            <div className="space-y-4">
              <label htmlFor={`${formId}-url`} className="block space-y-1 text-sm">
                <span>Authoritative public source URL</span>
                <Input
                  id={`${formId}-url`}
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => {
                    setSourceUrl(e.target.value);
                    setConfirmed(false);
                  }}
                  disabled={saving}
                  placeholder="https://…"
                />
              </label>
              <label htmlFor={`${formId}-evidence`} className="block space-y-1 text-sm">
                <span>Evidence of the same business</span>
                <Textarea
                  id={`${formId}-evidence`}
                  value={evidence}
                  onChange={(e) => {
                    setEvidence(e.target.value);
                    setConfirmed(false);
                  }}
                  disabled={saving}
                  maxLength={800}
                  placeholder="Match the official name, address and phone; explain any incorrect recorded city/postcode."
                />
              </label>
              <label htmlFor={`${formId}-confirmed`} className="flex items-start gap-2 text-sm">
                <Checkbox
                  id={`${formId}-confirmed`}
                  checked={confirmed}
                  disabled={saving}
                  onCheckedChange={(v) => setConfirmed(v === true)}
                />
                <span>
                  I checked the public source and both records describe the same business, not
                  simply the same premises.
                </span>
              </label>
              <Button
                disabled={
                  saving ||
                  preview.isFetching ||
                  !confirmed ||
                  !sourceUrl.startsWith('https://') ||
                  evidence.trim().length < 20
                }
                onClick={() => void submit()}
              >
                {saving ? 'Submitting…' : 'Submit for duplicate review'}
              </Button>
            </div>
          )
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!reviewId && (preview.isError || error) && (
          <Button
            variant="outline"
            disabled={saving || preview.isFetching}
            onClick={() => {
              setConfirmed(false);
              setError(null);
              void preview.refetch();
            }}
          >
            Refresh preflight
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
