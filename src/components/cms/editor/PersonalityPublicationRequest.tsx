import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { untypedRpc } from '@/integrations/supabase/untyped';

type RequestSnapshot =
  | { state: 'unavailable' }
  | {
      state: 'eligible' | 'already_queued';
      record: Record<string, unknown>;
      fingerprint: string;
      case_id: string | null;
    };
type RequestResult = { state: 'requested' | 'already_queued'; case_id: string | null };

function matchesSavedPublicationRecord(
  record: Record<string, unknown>,
  saved: Record<string, unknown>,
) {
  return [
    'id',
    'name',
    'wikidata_qid',
    'wikidata_status',
    'visibility',
    'review_status',
    'verification_status',
    'description',
    'bio',
    'profession',
    'lgbti_connection',
    'lgbti_details',
    'pronouns',
    'birth_date',
  ].every(
    (key) =>
      Object.prototype.hasOwnProperty.call(record, key) &&
      Object.prototype.hasOwnProperty.call(saved, key) &&
      saved[key] === record[key],
  );
}

export function PersonalityPublicationRequest({
  entityId,
  savedRecord,
  dirty,
  refresh,
}: {
  entityId: string;
  savedRecord: Record<string, unknown>;
  dirty: boolean;
  refresh: () => Promise<void>;
}) {
  const query = useQuery({
    queryKey: ['personality-publication-review-request', entityId],
    queryFn: async () => {
      const { data, error } = await untypedRpc<RequestSnapshot>(
        'get_personality_publication_review_request',
        { p_personality_id: entityId },
      );
      if (error || !data) throw new Error(error?.message || 'Could not check publication review.');
      return data;
    },
    enabled: !dirty && savedRecord.visibility === 'private',
    retry: false,
    staleTime: 0,
  });

  if (savedRecord.visibility !== 'private') return null;
  if (dirty)
    return (
      <p className="text-sm">
        Save or discard the current edits before requesting publication review.
      </p>
    );
  if (query.isPending || query.isFetching)
    return (
      <p className="text-sm" role="status">
        Checking publication review eligibility…
      </p>
    );
  if (query.error || !query.data)
    return (
      <p className="text-sm" role="alert">
        Publication review eligibility could not be checked. Your profile has not changed.
      </p>
    );
  if (query.data.state === 'unavailable')
    return (
      <p className="text-sm">Publication review request is unavailable for this saved record.</p>
    );
  if (query.data.state === 'already_queued')
    return (
      <p className="text-sm" role="status">
        Already in the publication review workflow. The saved profile is still private.
      </p>
    );
  if (
    !/^[0-9a-f]{64}$/.test(query.data.fingerprint) ||
    !matchesSavedPublicationRecord(query.data.record, savedRecord)
  )
    return (
      <div className="space-y-2">
        <p className="text-sm" role="alert">
          The saved profile changed. Refresh before requesting review.
        </p>
        <Button variant="outline" onClick={() => void refresh().then(() => query.refetch())}>
          Refresh
        </Button>
      </div>
    );

  return (
    <PublicationRequestControl
      key={query.data.fingerprint}
      entityId={entityId}
      fingerprint={query.data.fingerprint}
      onRequested={async () => {
        await query.refetch();
        await refresh();
      }}
    />
  );
}

function PublicationRequestControl({
  entityId,
  fingerprint,
  onRequested,
}: {
  entityId: string;
  fingerprint: string;
  onRequested: () => Promise<void>;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const mutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await untypedRpc<RequestResult>(
        'request_personality_publication_review',
        { p_personality_id: entityId, p_expected_fingerprint: fingerprint, p_confirmed: confirmed },
      );
      if (error || !data || !['requested', 'already_queued'].includes(data.state))
        throw new Error(error?.message || 'Publication review request could not be confirmed.');
      return data;
    },
    retry: false,
    onSuccess: () => {
      void onRequested().catch(() => {});
    },
  });
  return (
    <section aria-label="Publication review request" className="space-y-4">
      <h2 className="text-headline font-bold">Request publication review</h2>
      <p className="text-sm text-muted-foreground">
        This queues only this private profile for a human decision. It does not verify sources,
        approve an image, or publish anything. The limited pilot permits five new requests per
        rolling 24 hours.
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          disabled={mutation.isPending || mutation.isSuccess}
        />
        <span>
          I checked that this is a public person, and there is no unresolved identity or safety
          hold.
        </span>
      </label>
      <Button
        disabled={!confirmed || mutation.isPending || mutation.isSuccess}
        onClick={() => mutation.mutate()}
      >
        {mutation.isPending ? 'Requesting review…' : 'Request review for this profile'}
      </Button>
      {mutation.error && (
        <p role="alert" className="text-sm">
          {mutation.error.message}
        </p>
      )}
      {mutation.isSuccess && (
        <p role="status" className="text-sm">
          Review requested. The profile remains private.
        </p>
      )}
    </section>
  );
}
