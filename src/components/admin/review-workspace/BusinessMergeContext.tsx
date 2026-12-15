import { useEffect, useState } from 'react';
import { ExternalLink } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { StructuredValue } from '@/components/admin/triage/StructuredDataView';
import { useBusinessIdentityDecision, type BusinessMergeEvidence } from '@/hooks/useReviewCase';
import { reviewHttpUrl } from './reviewEvidence';

const fieldLabels: Record<string, string> = {
  description: 'Description',
  description_i18n: 'Translations',
  website: 'Website',
  email: 'Email',
  phone: 'Phone',
  address: 'Address',
  postal_code: 'Postal code',
  latitude: 'Latitude',
  longitude: 'Longitude',
  social: 'Social profiles',
  timezone: 'Time zone',
};

export function BusinessMergeContext({
  value,
  onOpenOrganization,
  caseId,
  fingerprint,
  busy = false,
  onSaved,
  onEditingChange,
  requireConfirmation = false,
}: {
  value: BusinessMergeEvidence;
  onOpenOrganization: (id: string) => void;
  caseId: string;
  fingerprint: string;
  busy?: boolean;
  onSaved: () => void;
  onEditingChange?: (editing: boolean) => void;
  requireConfirmation?: boolean;
}) {
  const mutation = useBusinessIdentityDecision();
  const [outcome, setOutcome] = useState<'merge' | 'separate' | ''>('');
  const [sourceUrl, setSourceUrl] = useState(
    () =>
      reviewHttpUrl(value.organization.website) ??
      reviewHttpUrl(value.surviving_organization?.website) ??
      '',
  );
  const [notes, setNotes] = useState('');
  const evidenceKey = JSON.stringify([
    fingerprint,
    value.organization.id,
    value.organization.updated_at,
    value.surviving_organization?.id,
    value.surviving_organization?.updated_at,
    value.venue_merge_at,
    value.field_transfer,
  ]);
  const [baseline, setBaseline] = useState(evidenceKey);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const confirmationKey = JSON.stringify([baseline, outcome, sourceUrl]);
  const stale = baseline !== evidenceKey;
  const needsConfirmation = outcome === 'merge' || requireConfirmation;
  const source = value.organization;
  const target = value.surviving_organization;
  const available =
    !!source.id &&
    !!source.updated_at &&
    !!target?.id &&
    !!target.updated_at &&
    !!value.venue_merge_at;
  const dirty = !!outcome || !!notes.trim();
  useEffect(() => {
    onEditingChange?.(dirty || mutation.isPending);
    return () => onEditingChange?.(false);
  }, [dirty, mutation.isPending, onEditingChange]);
  async function save() {
    if (
      !available ||
      !target ||
      !outcome ||
      stale ||
      busy ||
      mutation.isPending ||
      !reviewHttpUrl(sourceUrl) ||
      (needsConfirmation && confirmation !== confirmationKey)
    )
      return;
    try {
      await mutation.mutateAsync({
        caseId,
        fingerprint,
        updatedAt: source.updated_at!,
        targetId: target.id!,
        targetUpdatedAt: target.updated_at!,
        outcome,
        sourceUrl,
        notes,
        confirm: confirmation === confirmationKey,
      });
      setOutcome('');
      setNotes('');
      onEditingChange?.(false);
      onSaved();
    } catch {
      /* Mutation error stays beside the action. */
    }
  }
  const mergeDate = value.venue_merge_at ? new Date(value.venue_merge_at) : null;
  const pendingFields = value.pending_fields.map((field) => fieldLabels[field] ?? field);
  const pendingContacts = (['email', 'phone'] as const).filter((field) =>
    value.pending_fields.includes(field),
  );
  const survivingOrganizationId = value.surviving_organization?.id;
  const rows = [
    { label: 'Organization under review', record: value.organization },
    { label: 'Organization linked to the surviving venue', record: value.surviving_organization },
    { label: 'Previous venue', record: value.previous_venue },
    { label: 'Surviving venue', record: value.surviving_venue },
  ].filter(({ record }) => record !== null);

  return (
    <section aria-label="Business and venue records" className="space-y-2">
      <div className="space-y-2">
        <p className="text-sm">
          Compare these profiles. A venue merge alone does not prove they describe the same
          business.
        </p>
        {mergeDate && Number.isFinite(mergeDate.getTime()) && (
          <p className="text-sm text-muted-foreground">
            Venue merge recorded on{' '}
            <time dateTime={value.venue_merge_at ?? undefined}>
              {mergeDate.toLocaleDateString()}
            </time>
            .
          </p>
        )}
      </div>
      <dl className="grid gap-4 border-y border-border py-4 sm:grid-cols-2">
        {rows
          .filter(({ label }) => !['Previous venue', 'Surviving venue'].includes(label))
          .map(({ label, record }) => {
            if (!record) return null;
            const website = reviewHttpUrl(record.website);
            const locality = [record.city, record.country].filter(Boolean).join(', ');
            return (
              <div className="min-w-0 space-y-1" key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words text-sm font-medium">{record.name}</dd>
                {record.address && (
                  <dd className="break-words text-sm text-muted-foreground">{record.address}</dd>
                )}
                {locality && (
                  <dd className="break-words text-sm text-muted-foreground">{locality}</dd>
                )}
                {pendingContacts.map((field) => (
                  <dd className="break-words text-sm" key={field}>
                    <span className="text-muted-foreground">{fieldLabels[field]} · </span>
                    {record[field]?.trim() || 'Unavailable'}
                  </dd>
                ))}
                {record.closed && <dd className="text-sm">Marked closed in the catalogue</dd>}
                {website && (
                  <dd>
                    <a
                      href={website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-8 items-center gap-2 text-sm underline-offset-4 hover:underline"
                    >
                      {label === 'Surviving venue' ? 'Venue website' : 'Organization website'}
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  </dd>
                )}
              </div>
            );
          })}
      </dl>
      <details>
        <summary className="cursor-pointer text-sm font-medium">Venue merge evidence</summary>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          {rows
            .filter(({ label }) => ['Previous venue', 'Surviving venue'].includes(label))
            .map(({ label, record }) => (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{record?.name}</dd>
                <dd>
                  {[record?.address, record?.city, record?.country].filter(Boolean).join(' · ')}
                </dd>
                {pendingContacts.map((field) => (
                  <dd key={field}>{record?.[field]}</dd>
                ))}
                {reviewHttpUrl(record?.website) && (
                  <dd>
                    <a
                      href={reviewHttpUrl(record?.website)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-8 items-center text-sm underline"
                    >
                      Venue website
                    </a>
                  </dd>
                )}
              </div>
            ))}
        </dl>
      </details>
      {available && (
        <div className="space-y-4">
          <label
            htmlFor="business-identity-outcome"
            className="block space-y-2 text-sm font-medium"
          >
            Decision
            <select
              id="business-identity-outcome"
              className="min-h-11 w-full rounded-element border border-input bg-background px-4"
              value={outcome}
              disabled={busy || mutation.isPending}
              onChange={(event) => {
                setOutcome(event.target.value as typeof outcome);
                setConfirmation(null);
              }}
            >
              <option value="">Choose outcome</option>
              <option value="merge">Yes — merge into {target?.name}</option>
              <option value="separate">No — keep both businesses separate</option>
            </select>
          </label>
          {outcome && (
            <>
              <p className="text-sm text-muted-foreground">
                {outcome === 'merge'
                  ? `Keeps ${target?.name}. Missing details below transfer from ${source.name}; existing details stay. The earlier profile redirects to the surviving business.`
                  : 'Keeps both profiles and their existing links. Records your decision on this finding; no ownership relationship is verified.'}
              </p>
              {outcome === 'merge' && !!pendingFields.length && (
                <section aria-label="Details transferred by merge" className="space-y-2 text-sm">
                  <h4 className="font-medium">Missing details carried over</h4>
                  {value.field_transfer ? (
                    <StructuredValue value={value.field_transfer} />
                  ) : (
                    <p>{pendingFields.join(', ')}</p>
                  )}
                </section>
              )}
              <label
                htmlFor="business-identity-source"
                className="block space-y-2 text-sm font-medium"
              >
                Source supporting this decision
                <Input
                  id="business-identity-source"
                  type="url"
                  required
                  aria-describedby={
                    !reviewHttpUrl(sourceUrl) ? 'business-identity-source-help' : undefined
                  }
                  value={sourceUrl}
                  onChange={(event) => setSourceUrl(event.target.value)}
                  placeholder="https://…"
                />
              </label>
              {!reviewHttpUrl(sourceUrl) && (
                <p id="business-identity-source-help" className="text-sm text-muted-foreground">
                  Add a source link to save this decision.
                </p>
              )}
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  Note (optional)
                </summary>
                <label htmlFor="business-identity-note" className="sr-only">
                  Business review note (optional)
                </label>
                <Textarea
                  id="business-identity-note"
                  className="mt-2"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </details>
              {needsConfirmation && (
                <label
                  htmlFor="business-identity-confirm"
                  className="flex items-start gap-2 text-sm"
                >
                  <Checkbox
                    id="business-identity-confirm"
                    checked={confirmation === confirmationKey}
                    onCheckedChange={(checked) =>
                      setConfirmation(checked === true ? confirmationKey : null)
                    }
                  />
                  {outcome === 'merge'
                    ? 'I checked the source and transferred details. These are the same business.'
                    : 'I checked the source and consequences. Keep these businesses separate.'}
                </label>
              )}
              <Button
                onClick={() => void save()}
                disabled={
                  busy ||
                  mutation.isPending ||
                  stale ||
                  !reviewHttpUrl(sourceUrl) ||
                  (needsConfirmation && confirmation !== confirmationKey)
                }
              >
                {mutation.isPending
                  ? 'Saving…'
                  : outcome === 'merge'
                    ? 'Merge business profiles'
                    : 'Keep businesses separate'}
              </Button>
            </>
          )}
          {stale && (
            <div role="alert" className="space-y-2 text-sm">
              <p>Business evidence changed. Review the latest profiles before deciding.</p>
              <Button
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => {
                  setBaseline(evidenceKey);
                  setOutcome('');
                  setConfirmation(null);
                  setNotes('');
                }}
              >
                Discard decision
              </Button>
            </div>
          )}
          {mutation.error && (
            <p role="alert" className="text-sm text-destructive">
              {mutation.error.message}
            </p>
          )}
        </div>
      )}
      {!available && !!pendingFields.length && (
        <div className="space-y-2 text-sm">
          <h4 className="font-medium">Fields to verify</h4>
          <p className="text-muted-foreground">{pendingFields.join(', ')}</p>
        </div>
      )}
      {survivingOrganizationId && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Edit business details
          </summary>
          <Button
            className="mt-2"
            variant="outline"
            onClick={() => onOpenOrganization(survivingOrganizationId)}
          >
            Review surviving business details
          </Button>
        </details>
      )}
    </section>
  );
}
