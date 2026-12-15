import { useEffect, useRef, useState } from 'react';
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
type RecordEvidence = BusinessMergeEvidence['organization'];
type Outcome = 'merge' | 'separate' | 'link_venue' | 'independent';
type Props = {
  value: BusinessMergeEvidence;
  onOpenOrganization: (id: string) => void;
  onOpenVenue?: (id: string) => void;
  caseId: string;
  fingerprint: string;
  busy?: boolean;
  onSaved: () => void;
  onEditingChange?: (editing: boolean) => void;
  requireConfirmation?: boolean;
};

function RecordCard({
  label,
  record,
  contacts = [],
  websiteLabel,
}: {
  label: string;
  record: RecordEvidence | null;
  contacts?: Array<'email' | 'phone'>;
  websiteLabel: string;
}) {
  if (!record) return null;
  const website = reviewHttpUrl(record.website);
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium">{record.name}</dd>
      {record.address && (
        <dd className="break-words text-sm text-muted-foreground">{record.address}</dd>
      )}
      <dd className="break-words text-sm text-muted-foreground">
        {[record.city, record.country].filter(Boolean).join(', ')}
      </dd>
      {contacts.map((field) => (
        <dd key={field} className="break-words text-sm">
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
            {websiteLabel}
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </dd>
      )}
    </div>
  );
}

export function BusinessMergeContext({
  value,
  onOpenOrganization,
  onOpenVenue,
  caseId,
  fingerprint,
  busy = false,
  onSaved,
  onEditingChange,
  requireConfirmation = false,
}: Props) {
  const mutation = useBusinessIdentityDecision();
  const saving = useRef(false);
  const source = value.organization;
  const target = value.surviving_organization;
  const venue = value.surviving_venue;
  const currentPaired = !!(target && (!target.id || !source.id || target.id !== source.id));
  const [paired, setPaired] = useState(currentPaired);
  const record = paired ? target : venue;
  const initialSource =
    reviewHttpUrl(source.website) ?? (paired ? reviewHttpUrl(target?.website) : null) ?? '';
  const [sourceUrl, setSourceUrl] = useState(initialSource);
  const [notes, setNotes] = useState('');
  const evidenceKey = JSON.stringify([
    fingerprint,
    currentPaired,
    source.id,
    source.updated_at,
    source.safety_gated,
    source.roles,
    target?.id,
    target?.name,
    target?.updated_at,
    target?.safety_gated,
    venue?.id,
    venue?.updated_at,
    venue?.safety_gated,
    value.venue_merge_at,
    value.field_transfer,
  ]);
  const [baseline, setBaseline] = useState(evidenceKey);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const confirmationKey = JSON.stringify([baseline, sourceUrl]);
  const confirmed = confirmation === confirmationKey;
  const stale = baseline !== evidenceKey;
  const protectedDetails = [source, record].some(
    (entry) => entry && entry.safety_gated !== undefined && entry.safety_gated !== false,
  );
  const needsConfirmation = requireConfirmation || protectedDetails;
  const ready =
    !!source.id &&
    !!source.updated_at &&
    (paired ? !!target?.id && !!target.updated_at : !venue || (!!venue.id && !!venue.updated_at)) &&
    !busy &&
    !mutation.isPending &&
    !stale;
  const sourceValid = !!reviewHttpUrl(sourceUrl);
  const optionalSourceValid = !sourceUrl.trim() || sourceValid;
  const dirty = !!notes.trim() || sourceUrl !== initialSource || confirmed;
  const pendingFields = value.pending_fields.map((field) => fieldLabels[field] ?? field);
  const contacts = (['email', 'phone'] as const).filter((field) =>
    value.pending_fields.includes(field),
  );

  useEffect(() => {
    onEditingChange?.(dirty || mutation.isPending);
    return () => onEditingChange?.(false);
  }, [dirty, mutation.isPending, onEditingChange]);

  async function save(outcome: Outcome) {
    const changesRelationship = outcome === 'merge' || outcome === 'link_venue';
    if (!ready || saving.current || !optionalSourceValid || (changesRelationship && !sourceValid))
      return;
    if ((outcome === 'merge' || needsConfirmation) && !confirmed) return;
    if (changesRelationship && (protectedDetails || !value.venue_merge_at)) return;
    if (outcome === 'link_venue' && !source.roles?.includes('venue')) return;
    saving.current = true;
    try {
      await mutation.mutateAsync({
        caseId,
        fingerprint,
        updatedAt: source.updated_at!,
        targetId: record?.id ?? null,
        targetUpdatedAt: record?.updated_at ?? null,
        outcome,
        sourceUrl: sourceUrl.trim(),
        notes,
        confirm: confirmed,
      });
      onEditingChange?.(false);
      onSaved();
    } catch {
      /* Keep the draft beside the mutation error. */
    } finally {
      saving.current = false;
    }
  }

  return (
    <section
      aria-label={paired ? 'Business and venue records' : 'Business venue link'}
      className="space-y-4"
    >
      <p className="text-sm text-muted-foreground">
        {paired
          ? 'Compare these profiles. A venue merge alone does not prove they describe the same business.'
          : venue
            ? 'Check whether this business belongs to the proposed venue. Keeping it separate preserves its profile and existing relationships.'
            : 'A business can have an independent profile. Review whether it needs an additional catalogue link.'}
      </p>
      <dl className="grid gap-4 border-y border-border py-4 sm:grid-cols-2">
        <RecordCard
          label={paired ? 'Organization under review' : 'Business under review'}
          record={source}
          contacts={paired ? contacts : []}
          websiteLabel={paired ? 'Organization website' : 'Business website'}
        />
        <RecordCard
          label={paired ? 'Organization linked to the surviving venue' : 'Proposed venue'}
          record={record}
          contacts={paired ? contacts : []}
          websiteLabel={paired ? 'Organization website' : 'Venue website'}
        />
      </dl>
      {paired && (value.previous_venue || venue) && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Venue merge evidence</summary>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <RecordCard
              label="Previous venue"
              record={value.previous_venue}
              contacts={contacts}
              websiteLabel="Venue website"
            />
            <RecordCard
              label="Surviving venue"
              record={venue}
              contacts={contacts}
              websiteLabel="Venue website"
            />
          </dl>
        </details>
      )}
      {!paired && value.previous_venue && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Previous venue link
          </summary>
          <p className="mt-2 text-sm">
            {[value.previous_venue.name, value.previous_venue.address, value.previous_venue.city]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </details>
      )}
      {paired && !!pendingFields.length && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Missing details carried over by merge
          </summary>
          <section aria-label="Details transferred by merge" className="mt-2 text-sm">
            {value.field_transfer ? (
              <StructuredValue value={value.field_transfer} />
            ) : (
              <p>{pendingFields.join(', ')}</p>
            )}
          </section>
        </details>
      )}
      {!paired && !ready && !!pendingFields.length && (
        <div className="space-y-2 text-sm">
          <h4 className="font-medium">Fields to verify</h4>
          <p className="text-muted-foreground">{pendingFields.join(', ')}</p>
        </div>
      )}
      {record && (
        <label htmlFor="business-review-source" className="block space-y-2 text-sm font-medium">
          Source supporting this decision
          <Input
            id="business-review-source"
            type="url"
            value={sourceUrl}
            onChange={(event) => setSourceUrl(event.target.value)}
          />
        </label>
      )}
      {record && !optionalSourceValid && (
        <p className="text-sm text-muted-foreground">
          Enter a valid source link or clear it before saving.
        </p>
      )}
      {record && !sourceValid && optionalSourceValid && (
        <p className="text-sm text-muted-foreground">
          A source link is required for linking or merging.
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground">Note (optional)</summary>
        <label htmlFor="business-review-note" className="sr-only">
          Business review note (optional)
        </label>
        <Textarea
          id="business-review-note"
          className="mt-2"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </details>
      {(paired || needsConfirmation) && (
        <label htmlFor="business-review-confirm" className="flex items-start gap-2 text-sm">
          <Checkbox
            id="business-review-confirm"
            checked={confirmed}
            disabled={!ready}
            onCheckedChange={(checked) =>
              setConfirmation(checked === true ? confirmationKey : null)
            }
          />
          <span>
            {paired && !needsConfirmation
              ? 'Confirm merge: these profiles describe the same business.'
              : 'I checked the business identity, location and source.'}
          </span>
        </label>
      )}
      {protectedDetails && (
        <p role="status" className="text-sm text-muted-foreground">
          Protected details stay hidden. Keeping profiles separate preserves their visibility and
          relationships.
        </p>
      )}
      {!paired && venue && !source.roles?.includes('venue') && (
        <p role="status" className="text-sm text-muted-foreground">
          {source.roles
            ? 'Edit the business type before linking it as a venue, or keep its profile independent.'
            : 'Reload the business role details before linking this venue.'}
        </p>
      )}
      {(!source.id || !source.updated_at || (record && (!record.id || !record.updated_at))) && (
        <p role="status" className="text-sm text-muted-foreground">
          Current relationship details are unavailable. Reload the evidence before deciding.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={record ? 'outline' : 'default'}
          data-review-action="reject"
          disabled={!ready || !optionalSourceValid || (needsConfirmation && !confirmed)}
          onClick={() => void save(paired ? 'separate' : 'independent')}
        >
          {mutation.isPending
            ? 'Saving…'
            : paired
              ? 'Keep businesses separate'
              : venue
                ? 'Keep business separate'
                : 'Keep independent profile'}
        </Button>
        {record && (
          <Button
            data-review-action="approve"
            disabled={
              !ready ||
              !sourceValid ||
              protectedDetails ||
              !value.venue_merge_at ||
              (paired
                ? !confirmed
                : !source.roles?.includes('venue') || (needsConfirmation && !confirmed))
            }
            onClick={() => void save(paired ? 'merge' : 'link_venue')}
          >
            {paired ? 'Merge business profiles' : 'Link this venue'}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Resolves only this missing-link warning. Keeping profiles separate retains their existing
        relationships.
      </p>
      {stale && (
        <div role="alert" className="space-y-2 text-sm">
          <p>Business or venue evidence changed. Review the latest details before deciding.</p>
          <Button
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => {
              setBaseline(evidenceKey);
              setPaired(currentPaired);
              setSourceUrl(initialSource);
              setNotes('');
              setConfirmation(null);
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
      {paired && target?.id && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Edit business details
          </summary>
          <Button
            className="mt-2"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => onOpenOrganization(target.id!)}
          >
            Review surviving business details
          </Button>
        </details>
      )}
      {!paired && venue?.id && onOpenVenue && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Venue details</summary>
          <Button
            className="mt-2"
            variant="outline"
            disabled={busy || mutation.isPending}
            onClick={() => onOpenVenue(venue.id!)}
          >
            Edit proposed venue
          </Button>
        </details>
      )}
    </section>
  );
}
