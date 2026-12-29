import { useState } from 'react';
import { Check, ExternalLink, SkipForward } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { StructuredValue } from '@/components/admin/triage/StructuredDataView';
import { GovernanceSelectField } from '@/components/admin/triage/GovernanceFieldControls';
import { GOVERNANCE_SELECT_OPTIONS } from '@/components/admin/triage/governanceFieldControlUtils';
import {
  OWNERSHIP_VOCAB,
  SENSITIVE_TAGS,
  tagLabel,
} from '@/components/admin/review-queues/brandReviewVocab';
import {
  useReviewLookup,
  type ReviewItem,
  type ReviewLookupType,
  type ReviewDecision,
} from '@/hooks/useAdminReview';
import { VenueMatchPanel, type VenueMatchSelection } from './VenueMatchPanel';
import { VenueLocationOnlyReview } from './VenueLocationOnlyReview';
import { VenueCoordinatesOnlyReview } from './VenueCoordinatesOnlyReview';
import { VenueClosureOnlyReview } from './VenueClosureOnlyReview';
import { CityLinkReceiptRetry } from './CityLinkReceiptRetry';
import {
  cruiseSubmissionId,
  isCruiseSubmissionReview,
  isVenueMatchReview,
  reviewContract,
} from './reviewContracts';
import { CruiseSubmissionPanel } from './CruiseSubmissionPanel';
import { useCruiseSubmission } from '@/hooks/useCruiseSubmission';
import {
  EMPTY_CRUISE_REVIEW_CHOICE,
  applyCruiseReviewChoice,
  cruiseReviewReady,
  effectiveCruiseChoice,
  type CruiseSubmissionData,
} from '@/lib/cruiseSubmission';
import type { ReviewFlag } from './RecordPreview';
import { ReviewEvidencePanel } from './ReviewEvidencePanel';
import { CityBoundaryReviewContext } from './CityBoundaryReviewContext';
import { reviewEntityTable } from './reviewEvidence';
import { RepairSteps } from './RepairSteps';
import { TagSourceChecklist } from './TagSourceChecklist';
import { VenueStatusReportsPanel, type VenueStatusOutcome } from './VenueStatusReportsPanel';
import { repairGuidance, reviewDescriptionProblem } from './repairGuidance';
import { PublicationReview } from './PublicationReview';
import { publicationEvidence, type ClaimRow } from './publicationEvidence';
import { reviewInlineFields, useReviewContext } from '@/hooks/useReviewContext';
import { cityMappingBlockReason } from './cityMappingScope';

function Lookup({
  table,
  label,
  value,
  initialLabel,
  onChange,
}: {
  table: ReviewLookupType;
  label: string;
  value: string;
  initialLabel?: string;
  onChange: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const query = useReviewLookup(table, search, true);
  return (
    <div className="flex flex-col gap-2">
      <label className="text-sm font-medium" htmlFor={`review-lookup-${table}`}>
        {label}
      </label>
      <Input
        id={`review-lookup-${table}`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by name (at least 2 characters)"
      />
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          Search failed. Change the search to retry.
        </p>
      )}
      <select
        aria-label={`Choose ${label.toLowerCase()}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-element border border-input bg-background px-4 text-sm"
      >
        <option value="">Choose a result</option>
        {value && !query.data?.some((x) => x.id === value) && (
          <option value={value}>{initialLabel || 'Selected record'}</option>
        )}
        {query.data?.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
      {query.isFetching && (
        <p role="status" className="text-sm text-muted-foreground">
          Searching…
        </p>
      )}
      {query.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">No matching records. Try another name.</p>
      )}
    </div>
  );
}

type OwnershipEvidence = { url: string; description: string };
const EMPTY_OWNERSHIP_EVIDENCE: OwnershipEvidence = { url: '', description: '' };

function validOwnershipEvidence(evidence: OwnershipEvidence | undefined): boolean {
  if (!evidence?.description.trim()) return false;
  try {
    const url = new URL(evidence.url.trim());
    return (
      ['https:', 'http:'].includes(url.protocol) &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

interface Props {
  item: ReviewItem;
  busy: boolean;
  error?: string;
  onDecision: (decision: ReviewDecision) => void;
  onSkip: () => void;
  onBack: () => void;
  onEditingChange?: (editing: boolean) => void;
  decisionPending?: boolean;
}

export function ReviewTaskDetail({
  item,
  busy,
  error,
  onDecision,
  onSkip,
  onEditingChange,
  decisionPending = busy,
}: Props) {
  const meta = item.meta ?? {};
  const descriptionRepair =
    item.queue_type === 'event-quality' &&
    (/^DESCRIPTION_/.test(String(meta.issue_code)) ||
      meta.issue_code === 'description_cleanup_review');
  const livenessConfirmation =
    item.queue_type === 'event-quality' && meta.issue_code === 'LIVENESS_STALE';
  const baseContract = reviewContract(item);
  const contract =
    item.queue_type === 'event-quality' && meta.issue_code === 'LIVENESS_STALE'
      ? {
          ...baseContract,
          approve: 'Confirm event is current',
          consequence: 'Records that you checked this occurrence against its official source.',
        }
      : descriptionRepair
        ? { ...baseContract, approve: 'Resolve finding' }
        : baseContract;
  const venueMatch = isVenueMatchReview(item);
  const [venueSelection, setVenueSelection] = useState<VenueMatchSelection | null>(null);
  const cruise = isCruiseSubmissionReview(item);
  const cruiseRow = useCruiseSubmission(cruise ? cruiseSubmissionId(item) : null);
  const [rawCruiseChoice, setCruiseChoice] = useState(EMPTY_CRUISE_REVIEW_CHOICE);
  const cruiseData =
    cruiseRow.data?.data &&
    typeof cruiseRow.data.data === 'object' &&
    'cruise' in cruiseRow.data.data
      ? (cruiseRow.data.data as CruiseSubmissionData)
      : null;
  const cruiseChoice = effectiveCruiseChoice(cruiseData, rawCruiseChoice);
  const cruiseReady = !!cruiseData && cruiseReviewReady(cruiseData, cruiseChoice);
  const [description, setDescription] = useState(String(meta.draft_long ?? meta.description ?? ''));
  const [draftHook, setDraftHook] = useState(String(meta.draft_hook ?? ''));
  const [category, setCategory] = useState(
    String((meta.proposal as Record<string, unknown> | undefined)?.suggested ?? ''),
  );
  const [tags, setTags] = useState<string[]>(
    Array.isArray(meta.suggested_tags) ? (meta.suggested_tags as string[]) : [],
  );
  const [ownershipEvidence, setOwnershipEvidence] = useState<{
    itemId: string;
    claims: Record<string, OwnershipEvidence>;
  }>({ itemId: item.id, claims: {} });
  // Evidence belongs to the exact review item, never a previous auto-next case.
  const ownershipClaims: Record<string, OwnershipEvidence> =
    ownershipEvidence.itemId === item.id ? ownershipEvidence.claims : {};
  const selectedOwnershipTags = OWNERSHIP_VOCAB.filter((tag) => tags.includes(tag));
  const ownershipEvidenceReady = selectedOwnershipTags.every((tag) =>
    validOwnershipEvidence(ownershipClaims[tag]),
  );
  function changeOwnershipEvidence(tag: string, patch: Partial<OwnershipEvidence>) {
    setOwnershipEvidence((previous) => {
      const claims = previous.itemId === item.id ? previous.claims : {};
      return {
        itemId: item.id,
        claims: { ...claims, [tag]: { ...(claims[tag] ?? EMPTY_OWNERSHIP_EVIDENCE), ...patch } },
      };
    });
  }
  const proposedOrg = meta.org as { id?: string; name?: string } | undefined;
  const [orgId, setOrgId] = useState(proposedOrg?.id ?? '');
  const [adoptionChoice, setAdoptionChoice] = useState(proposedOrg?.id ? 'existing' : '');
  const [restoration, setRestoration] = useState('utility');
  const [locale, setLocale] = useState('de');
  const [role, setRole] = useState(String(meta.proposed_role_kind ?? ''));
  const [ontology, setOntology] = useState('none_applicable');
  const [cityId, setCityId] = useState('');
  const [countryId, setCountryId] = useState('');
  const [keepDistinct, setKeepDistinct] = useState(false);
  const [closureStatus, setClosureStatus] = useState<VenueStatusOutcome | ''>('');
  const [closureSource, setClosureSource] = useState('');
  const [validation, setValidation] = useState('');
  const [sourceIds, setSourceIds] = useState<string[]>([]);
  const workflow = item.queue_type;
  const personalityPublication = workflow === 'personality-publication';
  const publicationContext = useReviewContext(
    item,
    workflow === 'org-link-review' ? (adoptionChoice === 'existing' ? orgId : null) : undefined,
    !venueMatch && !cruise,
  );
  const previewUnavailable =
    !venueMatch && !cruise && (publicationContext.isLoading || publicationContext.isError);
  const publicationRecord = publicationContext.data?.record;
  // After "next", the previous record can still be on screen or in the cache. Neither button acts until
  // the record of this case has arrived.
  const recordLoading =
    !venueMatch && !cruise && (publicationContext.isLoading || publicationContext.isFetching);
  const protectedVenueTag = workflow === 'tags' && Boolean(item.risk_flags?.protected_venue_tag);
  const utilityTag =
    workflow === 'sensitive-tags' &&
    (publicationRecord?.publication_role ?? meta.publication_role) === 'utility';
  const descriptionReady = !reviewDescriptionProblem(publicationRecord?.description);
  const publicationTextLength = (field: string) =>
    Array.from(String(publicationRecord?.[field] ?? '').trim()).length;
  const publicationFlags: ReviewFlag[] = [
    ...(publicationTextLength('description') < 120 || publicationTextLength('description') > 240
      ? [{ field: 'description', reason: 'Summary: 120–240 characters.' }]
      : []),
    ...(publicationTextLength('lgbti_details') < 80
      ? [{ field: 'lgbti_details', reason: 'Community explanation: at least 80 characters.' }]
      : []),
    ...(!['community_member', 'activist', 'ally', 'representation'].includes(
      String(publicationRecord?.lgbti_connection ?? ''),
    )
      ? [
          {
            field: 'lgbti_connection',
            reason: 'Connection category: community member, activist, ally, or representation.',
          },
        ]
      : []),
  ];
  const publicationClaims = (publicationContext.data?.claims ?? []) as unknown as ClaimRow[];
  const publicationUnsourced = publicationRecord
    ? publicationEvidence(publicationRecord, publicationClaims).filter(
        (e) => e.status === 'missing',
      )
    : [];
  const publicationMissing = [
    ...publicationFlags.map((flag) => flag.reason),
    ...(publicationFlags.length
      ? []
      : publicationUnsourced.map((e) => `No source for ${e.field}.`)),
  ];
  // With nothing missing, the claim itself is what a person must check.
  // Repairs say which fields to look at; they are highlighted in the record preview.
  const repair = repairGuidance(item);
  const reviewFlags: ReviewFlag[] | undefined = !personalityPublication
    ? repair?.fields.length
      ? repair.fields
      : undefined
    : publicationFlags.length
      ? publicationFlags
      : [{ field: 'lgbti_details', reason: 'Check that a source supports this connection.' }];
  const publicationBlocked =
    personalityPublication &&
    (!publicationRecord ||
      publicationContext.isError ||
      publicationContext.isFetching ||
      publicationMissing.length > 0);
  const mappingBlockReason = cityMappingBlockReason(
    item,
    publicationContext.isError ? null : publicationContext.data?.cityMappingScope,
    publicationContext.isFetching,
  );
  const approvalBlockReason =
    mappingBlockReason ??
    (recordLoading
      ? 'Loading the current record…'
      : previewUnavailable
        ? 'Load the current record before approving.'
        : ['group-requests', 'tag-merges', 'milestone-duplicates'].includes(workflow) &&
            (!publicationRecord || !publicationContext.data?.related?.record)
          ? 'Load both sides of this review before approving.'
          : protectedVenueTag
            ? 'Protected venue tag approval requires a separate source-evidenced administrator review. Do not approve from this workflow.'
            : utilityTag
              ? 'Utility vocabulary stays unindexed. Finish article checks and change publication role before indexing.'
              : publicationBlocked
                ? 'Complete the profile and its source evidence before publishing.'
                : livenessConfirmation && !publicationRecord?.updated_at
                  ? 'Load the current event before confirming it.'
                  : descriptionRepair && !descriptionReady
                    ? 'Save a usable description before resolving this finding.'
                    : venueMatch && !venueSelection
                      ? 'Select a verified venue match below.'
                      : cruise && !cruiseReady
                        ? 'Choose the target event and resolve every itinerary port.'
                        : workflow === 'venue-status-reports' && !closureStatus
                          ? 'Choose open or permanently closed.'
                          : workflow === 'brand-ownership' && !ownershipEvidenceReady
                            ? 'Add a source URL and explain how it supports each selected ownership claim.'
                            : contract.approveDisabled
                              ? 'Correct the required fields using Edit before approving.'
                              : null);
  const issue = String(meta.issue_code ?? '');
  const needsDescription =
    workflow === 'editorial' ||
    (workflow === 'tag-restoration' && restoration === 'article') ||
    (workflow === 'milestone-review' && meta.field === 'description') ||
    (workflow === 'tag-editorial' &&
      [
        'article_missing_description',
        'article_unreviewed_prose',
        'article_localisation_unreviewed',
      ].includes(issue));
  const sourceCheck =
    workflow === 'tag-editorial' && issue === 'high_risk_missing_source' && Boolean(item.entity_id);
  const tagPair = item.queue_type === 'tags' && Boolean(item.risk_flags?.approve_unsupported);
  const requiresConfirm =
    tagPair ||
    Boolean(item.risk_flags?.requires_confirm) ||
    (workflow === 'brand-ownership' &&
      tags.some((t) => (SENSITIVE_TAGS as readonly string[]).includes(t)));
  const evidenceEntries = Object.entries(meta)
    .filter(([key]) => workflow !== 'editorial' || !['draft_long', 'draft_hook'].includes(key))
    .filter(
      ([key, value]) =>
        value != null &&
        ![
          'workflow',
          'tag_id',
          'place_id',
          'finding_id',
          'audit_id',
          'id',
          'entity_id',
          'milestone_id',
          'canonical_id',
          'duplicate_id',
          'created_at',
          'updated_at',
          'reviewer_id',
          'status',
          'review_case',
          'original_queue_type',
          'original_item_id',
          'description_i18n_candidates',
        ].includes(key),
    );

  function decide(action: 'approve' | 'reject', venueChoice = venueSelection) {
    if (
      decisionPending ||
      recordLoading ||
      mappingBlockReason ||
      (busy && !venueChoice?.event_location)
    )
      return;
    if (action === 'approve' && (publicationBlocked || utilityTag || protectedVenueTag)) return;
    if (action === 'approve' && descriptionRepair && !descriptionReady) return;
    let problem = '';
    if (
      action === 'approve' &&
      workflow === 'org-link-review' &&
      (!adoptionChoice || (adoptionChoice === 'existing' && !orgId))
    )
      problem = 'Choose an existing business or explicitly choose to create a new one.';
    if (action === 'approve' && workflow === 'venue-category' && !category)
      problem = 'Choose a category before applying it.';
    if (
      action === 'approve' &&
      needsDescription &&
      description.trim().length < (issue === 'article_localisation_unreviewed' ? 20 : 30)
    )
      problem = 'Write a complete reviewed description before saving.';
    if (action === 'approve' && workflow === 'trip-geography' && !cityId && !countryId)
      problem = 'Choose the correct city or country before resolving.';
    if (action === 'approve' && workflow === 'editorial' && !draftHook.trim())
      problem = 'Write a reviewed hook before publishing this draft.';
    if (action === 'approve' && venueMatch && !venueChoice)
      problem = 'Compare and select a current catalogue venue before linking.';
    if (action === 'approve' && cruise && !cruiseReady)
      problem = 'Pick a city for every port the submitter could not find.';
    if (action === 'approve' && sourceCheck && sourceIds.length === 0)
      problem = 'Tick the sources you opened and checked.';
    if (action === 'approve' && workflow === 'brand-ownership' && !ownershipEvidenceReady)
      problem = 'Add a source URL and explain how it supports each selected ownership claim.';
    setValidation(problem);
    if (problem) return;
    onDecision({
      item,
      action,
      // The existing RPC saves p_notes as the reviewed ownership evidence.
      // Only include evidence for claims actually being approved.
      notes:
        action === 'approve' && workflow === 'brand-ownership'
          ? selectedOwnershipTags
              .map((tag) => {
                const evidence = ownershipClaims[tag];
                return `${tag}: ${evidence.url.trim()}\n${evidence.description.trim()}`;
              })
              .join('\n\n')
          : '',
      // Clicking the decision button is the confirmation; the server still
      // requires the flag on risk-gated items, so it is sent with the action.
      confirm:
        (action === 'approve' || Boolean(item.risk_flags?.confirm_rejection)) && requiresConfirm,
      payload: {
        ...(publicationRecord?.updated_at && item.entity_id
          ? {
              record_version: {
                table: reviewEntityTable(item.entity_table),
                id: item.entity_id,
                updated_at: publicationRecord.updated_at,
              },
            }
          : {}),
        ...(livenessConfirmation ? { expected_updated_at: publicationRecord?.updated_at } : {}),
        ...(venueMatch ? venueChoice : {}),
        ...(cruise && cruiseData
          ? {
              cruise_event_id: cruiseChoice.eventId,
              cruise_data: applyCruiseReviewChoice(cruiseData, cruiseChoice),
            }
          : {}),
        ...(workflow === 'venue-status-reports'
          ? { closure_status: closureStatus, closure_source: closureSource.trim() }
          : {}),
        ...(sourceCheck ? { source_ids: sourceIds } : {}),
        city_id: cityId || null,
        country_id: countryId || null,
        organization_id: adoptionChoice === 'existing' ? orgId : null,
        category,
        tags: workflow === 'brand-ownership' ? selectedOwnershipTags : tags,
        decision: workflow === 'tag-editorial' ? ontology : restoration,
        description,
        draft_hook: draftHook,
        draft_long: description,
        locale,
        role,
        keep_distinct: keepDistinct,
      },
    });
  }
  return (
    <section
      className="flex min-h-full flex-col bg-card md:h-full md:min-h-0"
      aria-label={`Review ${item.title}`}
    >
      {/* Title, source, overdue, Edit and the mobile back button live in ReviewDecisionHeader. */}
      <div className="flex-1 px-4 py-4 text-sm md:min-h-0 md:overflow-y-auto md:px-6">
        {cruise && (
          <CruiseSubmissionPanel
            submissionId={cruiseSubmissionId(item)}
            row={cruiseRow.data}
            loading={cruiseRow.isLoading}
            error={cruiseRow.error}
            choice={cruiseChoice}
            onChange={setCruiseChoice}
          />
        )}
        {venueMatch && (
          <VenueMatchPanel
            item={item}
            busy={busy}
            selection={venueSelection}
            onSelect={setVenueSelection}
            onConfirm={(selection) => decide('approve', selection)}
            onOutcome={(outcome) => onDecision({ item, action: 'reject', payload: { outcome } })}
            onEditingChange={onEditingChange}
            decisionPending={decisionPending}
          />
        )}
        {workflow === 'venue-status-reports' && (
          <VenueStatusReportsPanel
            venueId={item.entity_id}
            outcome={closureStatus}
            source={closureSource}
            onOutcome={setClosureStatus}
            onSource={setClosureSource}
          />
        )}
        {!venueMatch && repair && (
          <RepairSteps item={item} guidance={repair} onEditingChange={onEditingChange} />
        )}
        {workflow === 'brand-ownership' && (
          <fieldset className="mb-4">
            <legend className="mb-4 text-base font-semibold">
              Up for review: which claims are true?
            </legend>
            <div className="flex flex-wrap gap-2">
              {OWNERSHIP_VOCAB.map((tag) => {
                const on = tags.includes(tag);
                const label = tagLabel(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setTags((old) => (on ? old.filter((t) => t !== tag) : [...old, tag]))
                    }
                    className={
                      on
                        ? 'inline-flex min-h-10 items-center gap-1 rounded-badge border border-foreground bg-foreground px-2 text-xs text-background'
                        : 'inline-flex min-h-10 items-center gap-1 rounded-badge border border-input px-2 text-xs'
                    }
                  >
                    {on && <Check size={12} />}
                    {label
                      .split(' ')
                      .map((word, index) =>
                        word.toLowerCase() === 'bipoc'
                          ? 'BIPOC'
                          : index === 0 || /^[A-Z]{2,}$/.test(word)
                            ? word
                            : word.toLowerCase(),
                      )
                      .join(' ')}
                  </button>
                );
              })}
            </div>
            {selectedOwnershipTags.map((tag) => {
              const evidence = ownershipClaims[tag] ?? EMPTY_OWNERSHIP_EVIDENCE;
              return (
                <fieldset key={tag} className="mt-4 flex flex-col gap-2">
                  <legend className="mb-2 text-sm font-semibold">{tagLabel(tag)} evidence</legend>
                  <label className="flex flex-col gap-2">
                    {tagLabel(tag)} source URL
                    <Input
                      type="url"
                      value={evidence.url}
                      placeholder="https://..."
                      onChange={(e) => changeOwnershipEvidence(tag, { url: e.target.value })}
                    />
                  </label>
                  <label className="flex flex-col gap-2">
                    {tagLabel(tag)} supporting evidence
                    <Textarea
                      value={evidence.description}
                      placeholder="What does this source explicitly say about this claim?"
                      onChange={(e) =>
                        changeOwnershipEvidence(tag, { description: e.target.value })
                      }
                    />
                  </label>
                </fieldset>
              );
            })}
          </fieldset>
        )}
        <VenueLocationOnlyReview item={item} onEditingChange={onEditingChange} />
        <VenueCoordinatesOnlyReview item={item} onEditingChange={onEditingChange} />
        <VenueClosureOnlyReview
          item={item}
          record={publicationContext.isError ? null : publicationRecord}
          recordLoading={recordLoading}
          onEditingChange={onEditingChange}
        />
        <CityLinkReceiptRetry item={item} />
        {personalityPublication ? (
          publicationRecord ? (
            <PublicationReview
              key={String(publicationRecord.updated_at ?? '')}
              record={publicationRecord}
              claims={publicationClaims}
              title={item.title}
              entityId={item.entity_id ?? ''}
              suggested={item.research_recommendation?.payload}
              review={item}
              onEditingChange={onEditingChange}
            />
          ) : (
            <p role={publicationContext.isError ? 'alert' : 'status'} className="text-sm">
              {publicationContext.isError || !publicationContext.isFetching
                ? "Couldn't load the profile. Reload to try again."
                : 'Loading the profile…'}
            </p>
          )
        ) : (
          !venueMatch &&
          (repair ? (
            <details>
              <summary className="cursor-pointer text-sm text-muted-foreground">
                Additional event evidence
              </summary>
              <ReviewEvidencePanel
                item={item}
                flags={reviewFlags}
                hideFields={repair.fields
                  .map((flag) => flag.field)
                  .filter((field) => reviewInlineFields(item.entity_table).includes(field))}
              />
            </details>
          ) : (
            <ReviewEvidencePanel
              item={item}
              flags={reviewFlags}
              hideSourceStatus={sourceCheck}
              candidateOrganizationId={
                workflow === 'org-link-review'
                  ? adoptionChoice === 'existing'
                    ? orgId
                    : null
                  : undefined
              }
            />
          ))
        )}
        <CityBoundaryReviewContext
          item={item}
          busy={busy || decisionPending}
          onRecheck={(token) =>
            onDecision({ item, action: 'approve', payload: { city_boundary_recheck: token } })
          }
        />
        <div className="mt-4 flex flex-col gap-4">
          <details className="order-last">
            <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
              Technical details
            </summary>
            <div className="mt-2 space-y-4">
              {evidenceEntries.map(([key, value]) => (
                <div key={key}>
                  <h3 className="mb-4 text-base font-semibold">
                    {key === 'current_value'
                      ? 'Value at proposal time'
                      : key === 'proposed_value'
                        ? 'Proposed change'
                        : key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}
                  </h3>
                  <StructuredValue value={value} />
                </div>
              ))}
            </div>
          </details>
          {workflow === 'org-link-review' && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-4 text-base font-semibold">Business to link</legend>
              <GovernanceSelectField
                value={adoptionChoice}
                ariaLabel="Business adoption strategy"
                onChange={setAdoptionChoice}
                options={[
                  { value: '', label: 'Choose how to link' },
                  { value: 'existing', label: 'Link an existing business' },
                  { value: 'new', label: 'Create a new business from this proposal' },
                ]}
              />
              {adoptionChoice === 'existing' && (
                <Lookup
                  table="organizations"
                  label="Business"
                  value={orgId}
                  initialLabel={proposedOrg?.name}
                  onChange={setOrgId}
                />
              )}
            </fieldset>
          )}
          {workflow === 'trip-geography' && (
            <>
              <Lookup table="cities" label="Destination city" value={cityId} onChange={setCityId} />
              <Lookup
                table="countries"
                label="Destination country"
                value={countryId}
                onChange={setCountryId}
              />
            </>
          )}
          {workflow === 'venue-category' && (
            <GovernanceSelectField
              value={category}
              ariaLabel="Venue category"
              onChange={setCategory}
              options={[
                { value: '', label: 'Choose a category' },
                ...(GOVERNANCE_SELECT_OPTIONS['venue-category'] ?? []),
              ]}
            />
          )}
          {workflow === 'tag-restoration' && (
            <GovernanceSelectField
              value={restoration}
              ariaLabel="Restoration publication role"
              onChange={setRestoration}
              options={[
                { value: 'utility', label: 'Utility vocabulary (not indexed)' },
                { value: 'article', label: 'Reviewed glossary article' },
              ]}
            />
          )}
          {workflow === 'tag-editorial' && issue === 'article_ontology_unreviewed' && (
            <GovernanceSelectField
              value={ontology}
              ariaLabel="Ontology decision"
              onChange={setOntology}
              options={[
                { value: 'none_applicable', label: 'No relations apply' },
                { value: 'reviewed', label: 'Approved relations reviewed' },
              ]}
            />
          )}
          {sourceCheck && item.entity_id && (
            <TagSourceChecklist
              tagId={item.entity_id}
              selected={sourceIds}
              onChange={setSourceIds}
              recordedStatus={
                typeof meta.evidence === 'object' &&
                meta.evidence !== null &&
                'status' in meta.evidence &&
                typeof meta.evidence.status === 'string'
                  ? meta.evidence.status
                  : undefined
              }
            />
          )}
          {workflow === 'tag-editorial' && issue === 'article_localisation_unreviewed' && (
            <GovernanceSelectField
              value={locale}
              ariaLabel="Translation language"
              onChange={setLocale}
              options={['de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'uk', 'sv'].map(
                (value) => ({
                  value,
                  label: new Intl.DisplayNames(['en'], { type: 'language' }).of(value) ?? value,
                }),
              )}
            />
          )}
          {workflow === 'editorial' && (
            <label
              htmlFor="review-editorial-hook"
              className="flex flex-col gap-2 text-sm font-medium"
            >
              Reviewed hook
              <Textarea
                id="review-editorial-hook"
                value={draftHook}
                onChange={(e) => setDraftHook(e.target.value)}
              />
            </label>
          )}
          {needsDescription && (
            <label className="flex flex-col gap-2 text-sm font-medium">
              {issue === 'article_localisation_unreviewed'
                ? 'Reviewed translation'
                : 'Reviewed description'}
              <Textarea
                id="review-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-40 font-normal leading-relaxed"
              />
            </label>
          )}
          {workflow === 'milestone-links' && (
            <label htmlFor="review-role" className="flex flex-col gap-2 text-sm font-medium">
              Relationship role
              <Input id="review-role" value={role} onChange={(e) => setRole(e.target.value)} />
            </label>
          )}
          {workflow === 'tag-merges' && (
            <label htmlFor="review-distinct" className="flex min-h-10 items-center gap-2 text-sm">
              <Checkbox
                id="review-distinct"
                checked={keepDistinct}
                onCheckedChange={(v) => setKeepDistinct(v === true)}
              />
              When keeping separate, exclude this pair from future merge suggestions
            </label>
          )}
          {typeof meta.sample_url === 'string' &&
            typeof meta.sample_url === 'string' &&
            /^https?:\/\//.test(meta.sample_url) && (
              <a
                href={meta.sample_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm underline underline-offset-4"
              >
                Open source
                <ExternalLink size={14} />
              </a>
            )}
        </div>
      </div>
      <footer className="sticky bottom-0 z-10 md:static shrink-0 border-t border-border bg-muted px-4 py-2 md:px-6">
        {!venueMatch && (
          <p className="mb-2 text-xs text-muted-foreground">{contract.consequence}</p>
        )}
        {approvalBlockReason && !venueMatch && (
          <p role="status" className="mb-2 text-xs font-medium">
            {approvalBlockReason}
          </p>
        )}
        {(error || validation) && (
          <p role="alert" className="mb-2 text-sm leading-relaxed text-destructive">
            {error || validation}
          </p>
        )}
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onSkip}
            disabled={busy}
            className="min-h-10 shrink-0"
          >
            <SkipForward size={14} className="mr-1" />
            Skip
          </Button>
          <div
            className={
              contract.rejectDisabled ? 'grid flex-1 gap-2' : 'grid flex-1 grid-cols-2 gap-2'
            }
          >
            {!contract.rejectDisabled && (
              <Button
                variant="outline"
                data-review-action="reject"
                onClick={() => decide('reject')}
                disabled={busy || recordLoading || Boolean(mappingBlockReason)}
                className="min-h-10 min-w-0 whitespace-normal px-2"
              >
                <span>{contract.reject}</span>
              </Button>
            )}
            {!venueMatch && (
              <Button
                data-review-action="approve"
                onClick={() => decide('approve')}
                disabled={busy || Boolean(approvalBlockReason)}
                className="min-h-10 min-w-0 whitespace-normal px-2"
              >
                <Check size={16} className="mr-1.5 hidden shrink-0 sm:inline" />
                <span>{decisionPending ? 'Saving…' : contract.approve}</span>
              </Button>
            )}
          </div>
        </div>
      </footer>
    </section>
  );
}
