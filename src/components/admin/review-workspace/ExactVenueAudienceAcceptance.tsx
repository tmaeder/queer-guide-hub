import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { untypedRpc } from '@/integrations/supabase/untyped';

type Preview = {
  cohort: number;
  open: number;
  already_decided: number;
  eligible: number;
  excluded: number;
  all_cited_tags_reviewed: number;
  eligible_digest: string;
};

const rpc = 'accept_exact_venue_audience_20270101';

function isPreview(value: Preview | null): value is Preview {
  return (
    value !== null &&
    value.cohort === 1956 &&
    Number.isInteger(value.open) &&
    Number.isInteger(value.already_decided) &&
    Number.isInteger(value.eligible) &&
    Number.isInteger(value.excluded) &&
    Number.isInteger(value.all_cited_tags_reviewed) &&
    value.open >= 0 &&
    value.already_decided >= 0 &&
    value.eligible >= 0 &&
    value.excluded >= 0 &&
    value.all_cited_tags_reviewed >= 0 &&
    value.all_cited_tags_reviewed <= value.eligible &&
    value.open + value.already_decided === value.cohort &&
    value.eligible + value.excluded === value.open &&
    /^[a-f0-9]{32}$/.test(value.eligible_digest)
  );
}

/** Single historical owner-approved scope. The backend verifies admin JWT and current eligibility. */
export function ExactVenueAudienceAcceptance({ onApplied }: { onApplied: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  async function run(apply: boolean) {
    if (inFlight.current || (apply && (!preview || !confirmation || preview.eligible === 0)))
      return;
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    setConfirmation(false);
    try {
      if (apply && preview) {
        const { data, error } = await untypedRpc<{ accepted: number; excluded: number }>(rpc, {
          p_apply: true,
          p_expected_eligible: preview.eligible,
          p_expected_digest: preview.eligible_digest,
        });
        setPreview(null);
        if (error || !data || data.accepted !== preview.eligible) {
          setMessage(
            'Approval unavailable or scope changed. No further action without a fresh preview.',
          );
          return;
        }
        setMessage(`${data.accepted} approved; ${data.excluded} still held.`);
        onApplied();
      } else {
        setPreview(null);
        const { data, error } = await untypedRpc<Preview>(rpc, { p_apply: false });
        if (error || !isPreview(data)) {
          setMessage('Exact cohort preview unavailable or authorization denied.');
          return;
        }
        setPreview(data);
      }
    } catch {
      setPreview(null);
      setMessage('Request unavailable. Check the current server state before trying again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <details className="border-b border-border py-2 text-sm">
      <summary className="cursor-pointer font-medium">
        Exact venue audience review (2027-01-01)
      </summary>
      <p className="my-2 text-muted-foreground">
        Owner-approved interpretation of existing public venue tags only. This is not independent
        source verification. Protected, private, adult-sensitive, uncertain or already-decided
        records are excluded.
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => void run(false)}
      >
        Preview exact eligible audience proposals
      </Button>
      {preview && (
        <div className="my-2 space-y-2">
          <p>
            {preview.eligible} eligible · {preview.excluded} excluded · {preview.already_decided}{' '}
            already decided.
            {preview.all_cited_tags_reviewed} eligible records have all cited tag assignments
            individually reviewed.
          </p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={confirmation}
              disabled={busy || preview.eligible === 0}
              onChange={(event) => setConfirmation(event.target.checked)}
            />
            Apply only this exact preview of existing public venue audience facets.
          </label>
          <Button
            type="button"
            size="sm"
            disabled={busy || !confirmation || preview.eligible === 0}
            onClick={() => void run(true)}
          >
            Approve {preview.eligible} exact eligible audience proposals
          </Button>
        </div>
      )}
      {message && (
        <p role="status" className="my-2">
          {message}
        </p>
      )}
    </details>
  );
}
