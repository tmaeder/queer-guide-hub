import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface Eligible {
  eligible: true;
  fingerprint: string;
  source_id: string;
  audit_id: string;
  title: string;
  venue: string;
  local_start: string;
  keep_local_start: string;
  source_url: string;
  official_url: string;
  drop_slug: string;
  keep_slug: string;
}
type Preview = Eligible | { eligible: false; reason: string };

const REASONS: Record<string, string> = {
  not_in_reviewed_manifest: 'This event is not part of the reviewed restoration group.',
  legacy_audit_changed_or_ambiguous: 'Original merge evidence changed or is ambiguous.',
  event_identity_or_public_safety_changed:
    'Event identity or its existing public safety state changed.',
  venue_safety_or_identity_changed: 'The venue is no longer an exact eligible public venue.',
  exact_original_receipt_changed: 'The original publisher receipt changed.',
  receipt_date_conflicts: 'The original receipt does not confirm this occurrence.',
  source_attribution_ambiguous: 'The source attribution cannot be restored exactly.',
  redirect_history_ambiguous: 'The original redirect history cannot be restored exactly.',
  additional_dependencies_or_pair_decision:
    'Other relationships or a review decision need separate consideration.',
};

/** Separate, narrowly reviewed correction on a merged-away public theatre
 * record. Does not expose or call generic force-unmerge. */
export function RestoreLegacyTheatreOccurrenceDialog({
  dropId,
  onClose,
  onRestored,
}: {
  dropId: string;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [confirmation, setConfirmation] = useState<string>();
  const [clear, setClear] = useState<string>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const query = useQuery({
    queryKey: ['legacy-theatre-occurrence-restore', dropId],
    queryFn: async () => {
      const { data, error } = await untypedRpc('review_legacy_theatre_restore_preview', {
        p_drop_id: dropId,
      });
      if (error) throw error;
      return data as Preview;
    },
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const data = query.data?.eligible ? query.data : undefined;
  const ready =
    !!data &&
    !query.isFetching &&
    !busy &&
    confirmation === data.fingerprint &&
    clear === data.fingerprint &&
    note.trim().length >= 20 &&
    note.trim().length <= 1000;
  async function restore() {
    if (!data || !ready) return;
    setBusy(true);
    setFailure(undefined);
    let restored = false;
    try {
      const { data: result, error } = await untypedRpc('review_legacy_theatre_restore', {
        p_drop_id: dropId,
        p_source_id: data.source_id,
        p_fingerprint: data.fingerprint,
        p_official_url: data.official_url,
        p_local_start: data.local_start,
        p_note: note.trim(),
        p_confirm: true,
        p_clear_publisher_ticket: true,
      });
      restored = !error && (result as { restored?: boolean } | null)?.restored === true;
    } catch {
      // A lost response is not proof that the server transaction failed.
    } finally {
      setBusy(false);
    }
    if (!restored) {
      setFailure(
        'Restoration could not be confirmed. Reload the preview and check the current status before retrying.',
      );
      setConfirmation(undefined);
      setClear(undefined);
      void query.refetch();
      return;
    }
    toast.success(
      'Separate theatre occurrence restored. The original source receipt was preserved.',
    );
    onRestored();
    onClose();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Restore separate theatre occurrence</DialogTitle>
          <DialogDescription>
            Only an explicitly reviewed original occurrence can be restored. Other merged records
            remain unchanged.
          </DialogDescription>
        </DialogHeader>
        {query.isPending && <p role="status">Loading exact restoration evidence…</p>}
        {query.isError && (
          <p role="alert">
            Preview unavailable.{' '}
            <Button variant="outline" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </p>
        )}
        {query.data && !query.data.eligible && (
          <p role="alert">{REASONS[query.data.reason] ?? 'Restoration is not eligible.'}</p>
        )}
        {data && (
          <div className="space-y-4 text-sm">
            <dl className="space-y-2">
              <div>
                <dt className="font-semibold">Separate occurrence</dt>
                <dd>
                  {data.title} · {data.venue} · {data.local_start} (Berlin)
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Event that stays</dt>
                <dd>
                  {data.keep_local_start} (Berlin) · /events/{data.keep_slug}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Official programme</dt>
                <dd>
                  <a href={data.official_url} target="_blank" rel="noreferrer">
                    {data.official_url}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Original publisher receipt (preserved)</dt>
                <dd>
                  <a href={data.source_url} target="_blank" rel="noreferrer">
                    {data.source_url}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="font-semibold">What changes</dt>
                <dd>
                  Only the exact original source returns to /events/{data.drop_slug}; its old merge
                  redirect is removed. The publisher listing is cleared from the ticket field; no
                  replacement checkout is invented. An audited human distinct-occurrence decision
                  prevents a repeat merge.
                </dd>
              </div>
            </dl>
            <label className="block" htmlFor="legacy-occurrence-evidence-note">
              <span className="font-semibold">Evidence note</span>
              <Textarea
                id="legacy-occurrence-evidence-note"
                aria-label="Evidence note"
                value={note}
                maxLength={1000}
                onChange={(event) => setNote(event.target.value)}
                placeholder="State the exact title, local date/time and venue from the official programme."
                disabled={busy || query.isFetching}
              />
            </label>
            <div className="flex items-start gap-2">
              <Checkbox
                id="legacy-occurrence-confirm"
                checked={confirmation === data.fingerprint}
                onCheckedChange={(value) =>
                  setConfirmation(value === true ? data.fingerprint : undefined)
                }
                disabled={busy || query.isFetching}
              />
              <label htmlFor="legacy-occurrence-confirm">
                I verified the current official programme: this is a distinct occurrence at that
                venue and local time. Restore its existing approved public record.
              </label>
            </div>
            <div className="flex items-start gap-2">
              <Checkbox
                id="legacy-occurrence-ticket"
                checked={clear === data.fingerprint}
                onCheckedChange={(value) => setClear(value === true ? data.fingerprint : undefined)}
                disabled={busy || query.isFetching}
              />
              <label htmlFor="legacy-occurrence-ticket">
                Clear only the original publisher listing from the ticket field.
              </label>
            </div>
          </div>
        )}
        {failure && <p role="alert">{failure}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ready} onClick={() => void restore()}>
            {busy ? 'Restoring…' : 'Restore separate occurrence'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
