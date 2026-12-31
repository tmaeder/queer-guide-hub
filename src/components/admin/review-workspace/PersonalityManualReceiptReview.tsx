import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import type { ReviewCaseDetails, ReviewCaseInfo } from '@/hooks/useReviewCase';
import { untypedRpc } from '@/integrations/supabase/untyped';

const fields = [
  ['description', 'Description'],
  ['bio', 'Biography'],
  ['profession', 'Profession'],
  ['lgbti_connection', 'Community connection'],
  ['lgbti_details', 'Community details'],
  ['pronouns', 'Pronouns'],
] as const;
type Field = (typeof fields)[number][0];
type Outcome = 'accept_for_promotion' | 'reject' | 'needs_changes';
type State = Outcome | 'awaiting_independent_review';
type CaseScope = { caseId: string; fingerprint: string; entityId: string };
type ReceiptChoice = { id: string; source_title: string };
type ReceiptList = {
  snapshotFingerprint: string;
  recordVersion: string;
  fieldValue: string;
  receipts: ReceiptChoice[];
  hasMore: boolean;
};
type Context = {
  scope: 'private_receipt_decision_only';
  case_id: string;
  case_fingerprint: string;
  personality_id: string;
  receipt_id: string;
  field_name: Field;
  field_value: string;
  identity_snapshot: { name: string; wikidata_qid: string; birth_date: string };
  source_url: string;
  source_title: string;
  source_language: string;
  quote_excerpts: string[];
  connection_basis: 'identity' | 'activism' | 'allyship' | 'cultural_work' | null;
  historical_person: boolean;
  receipt_snapshot_fingerprint: string;
  record_version: string;
  case_version: string;
  publication_fingerprint: string;
  review_fingerprint: string;
  state: State;
  decision_current: boolean;
};

const privateScope = 'private_receipt_decision_only';
const uuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const fingerprint = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const version = (value: unknown): value is string =>
  typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value);
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const bounded = (value: unknown, maximum: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
const outcomes: Outcome[] = ['accept_for_promotion', 'reject', 'needs_changes'];

function exactCase(data: ReviewCaseDetails, expectedCaseId: string): CaseScope | null {
  const item = data.item;
  const info = item?.meta?.review_case as ReviewCaseInfo | undefined;
  const member = data.members?.[0];
  if (
    !uuid(expectedCaseId) ||
    data.id !== expectedCaseId ||
    data.family !== 'record' ||
    !/^(?:[a-f0-9]{32}|[a-f0-9]{64})$/.test(data.fingerprint || '') ||
    data.members?.length !== 1 ||
    item?.id !== data.id ||
    item.queue_type !== 'review-case' ||
    item.status !== 'pending' ||
    item.entity_table !== 'personalities' ||
    item.meta.original_queue_type !== 'personality-publication' ||
    info?.id !== data.id ||
    info.family !== 'record' ||
    info.stage !== 'ready' ||
    info.member_count !== 1 ||
    info.fingerprint !== data.fingerprint ||
    !member ||
    member.queue_type !== 'personality-publication' ||
    member.entity_table !== 'personalities' ||
    member.status !== 'pending' ||
    !uuid(member.entity_id) ||
    member.id !== member.entity_id ||
    item.meta.original_item_id !== member.id ||
    item.entity_id !== member.entity_id
  )
    return null;
  return { caseId: data.id, fingerprint: data.fingerprint, entityId: member.entity_id };
}

async function loadReceipts(scope: CaseScope, field: Field): Promise<ReceiptList> {
  const { data, error } = await untypedRpc('get_personality_manual_receipts', {
    p_personality_id: scope.entityId,
    p_field_name: field,
  });
  const result = object(data);
  const snapshot = object(result.snapshot);
  if (
    error ||
    result.scope !== 'private_pending_staff_evidence_only' ||
    snapshot.personality_id !== scope.entityId ||
    snapshot.field_name !== field ||
    snapshot.visibility !== 'private' ||
    snapshot.verification_status !== 'pending' ||
    !fingerprint(snapshot.fingerprint) ||
    !version(snapshot.record_version) ||
    !bounded(snapshot.field_value, 20000) ||
    typeof result.has_more !== 'boolean' ||
    !Array.isArray(result.receipts) ||
    result.receipts.length > 50
  )
    throw new Error('Receipt list unavailable');
  const receipts: ReceiptChoice[] = [];
  for (const raw of result.receipts) {
    const receipt = object(raw);
    if (
      receipt.state === 'pending' &&
      receipt.stale === false &&
      receipt.snapshot_fingerprint === snapshot.fingerprint &&
      uuid(receipt.id) &&
      bounded(receipt.source_title, 250)
    )
      receipts.push({ id: receipt.id, source_title: receipt.source_title });
  }
  if (new Set(receipts.map((row) => row.id)).size !== receipts.length)
    throw new Error('Receipt list unavailable');
  return {
    snapshotFingerprint: snapshot.fingerprint,
    recordVersion: snapshot.record_version,
    fieldValue: snapshot.field_value,
    receipts,
    hasMore: result.has_more,
  };
}

async function loadContext(
  scope: CaseScope,
  field: Field,
  receiptId: string,
  list: ReceiptList,
): Promise<Context> {
  const { data, error } = await untypedRpc('get_personality_manual_receipt_review', {
    p_case_id: scope.caseId,
    p_receipt_id: receiptId,
    p_case_fingerprint: scope.fingerprint,
  });
  const value = object(data);
  const identity = object(value.identity_snapshot);
  if (
    error ||
    value.scope !== privateScope ||
    value.case_id !== scope.caseId ||
    value.case_fingerprint !== scope.fingerprint ||
    value.personality_id !== scope.entityId ||
    value.receipt_id !== receiptId ||
    value.field_name !== field ||
    value.field_value !== list.fieldValue ||
    value.receipt_snapshot_fingerprint !== list.snapshotFingerprint ||
    value.record_version !== list.recordVersion ||
    !version(value.case_version) ||
    !fingerprint(value.publication_fingerprint) ||
    !fingerprint(value.review_fingerprint) ||
    !bounded(identity.name, 1000) ||
    typeof identity.wikidata_qid !== 'string' ||
    !/^Q[1-9]\d*$/.test(identity.wikidata_qid) ||
    !bounded(identity.birth_date, 32) ||
    !bounded(value.source_url, 2048) ||
    !bounded(value.source_title, 250) ||
    !bounded(value.source_language, 32) ||
    !Array.isArray(value.quote_excerpts) ||
    value.quote_excerpts.length < 1 ||
    value.quote_excerpts.length > 4 ||
    !value.quote_excerpts.every((quote) => bounded(quote, 1000)) ||
    ![null, 'identity', 'activism', 'allyship', 'cultural_work'].includes(
      value.connection_basis as null | string,
    ) ||
    typeof value.historical_person !== 'boolean' ||
    !['awaiting_independent_review', ...outcomes].includes(String(value.state)) ||
    typeof value.decision_current !== 'boolean' ||
    (value.state === 'awaiting_independent_review' && value.decision_current !== false)
  )
    throw new Error('Receipt review unavailable');
  return {
    scope: privateScope,
    case_id: scope.caseId,
    case_fingerprint: scope.fingerprint,
    personality_id: scope.entityId,
    receipt_id: receiptId,
    field_name: field,
    field_value: list.fieldValue,
    identity_snapshot: {
      name: identity.name,
      wikidata_qid: identity.wikidata_qid,
      birth_date: identity.birth_date,
    },
    source_url: value.source_url,
    source_title: value.source_title,
    source_language: value.source_language,
    quote_excerpts: value.quote_excerpts as string[],
    connection_basis: value.connection_basis as Context['connection_basis'],
    historical_person: value.historical_person,
    receipt_snapshot_fingerprint: list.snapshotFingerprint,
    record_version: list.recordVersion,
    case_version: value.case_version,
    publication_fingerprint: value.publication_fingerprint,
    review_fingerprint: value.review_fingerprint,
    state: value.state as State,
    decision_current: value.decision_current,
  };
}

const rejectReasons = [
  ['wrong_person', 'Different person'],
  ['not_public', 'Not publicly disclosed'],
  ['insufficient_evidence', 'Insufficient evidence'],
  ['field_mismatch', 'Does not support the entire saved field'],
  ['unsafe_or_ambiguous', 'Unsafe or ambiguous'],
] as const;
const acceptReasons = [
  ['public_first_person', 'Public first-person source'],
  ['authoritative_historical', 'Authoritative historical evidence'],
  ['official_public_profession', 'Official public professional source'],
  ['documented_public_representation', 'Documented public representation'],
] as const;
function allowedReasons(context: Context, outcome: Outcome | '') {
  if (!outcome) return [];
  if (outcome !== 'accept_for_promotion') return rejectReasons;
  return acceptReasons.filter(([reason]) => {
    if (reason === 'authoritative_historical' && !context.historical_person) return false;
    if (context.field_name === 'pronouns') return reason === 'public_first_person';
    if (context.connection_basis === 'identity')
      return reason === 'public_first_person' || reason === 'authoritative_historical';
    if (context.connection_basis !== null && reason === 'official_public_profession') return false;
    return true;
  });
}

const selectClass =
  'h-10 w-full rounded-element border border-input bg-background px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function PersonalityManualReceiptReview({
  data,
  caseId,
  unavailable,
  busy,
  refreshing,
  refreshVersion,
}: {
  data: ReviewCaseDetails;
  caseId: string;
  unavailable: boolean;
  busy: boolean;
  refreshing: boolean;
  refreshVersion: number;
}) {
  const scope = exactCase(data, caseId);
  if (!scope || unavailable || busy) return null;
  return (
    <AuthorizedReview
      key={scope.caseId + ':' + scope.fingerprint + ':' + scope.entityId}
      scope={scope}
      refreshing={refreshing}
      refreshVersion={refreshVersion}
    />
  );
}

function AuthorizedReview({
  scope,
  refreshing,
  refreshVersion,
}: {
  scope: CaseScope;
  refreshing: boolean;
  refreshVersion: number;
}) {
  const { user, loading } = useAuth();
  const roles = useAdminRoles();
  if (
    !user?.id ||
    loading ||
    user.is_anonymous !== false ||
    roles.loading ||
    !roles.isAdmin ||
    !roles.userRoles.some((role) => role.user_id === user.id && role.role === 'admin')
  )
    return null;
  return (
    <FieldPicker
      key={user.id}
      scope={scope}
      refreshing={refreshing}
      refreshVersion={refreshVersion}
    />
  );
}

function FieldPicker({
  scope,
  refreshing,
  refreshVersion,
}: {
  scope: CaseScope;
  refreshing: boolean;
  refreshVersion: number;
}) {
  const [field, setField] = useState<Field | ''>('');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  return (
    <section className="space-y-4" aria-label="Independent private source receipt review">
      <h3 className="text-base font-semibold">Independent private source receipt review</h3>
      <p className="text-sm text-muted-foreground">
        Review one pending source receipt independently. A receipt decision is not a verified source
        or claim and does not approve this profile, image or publication.
      </p>
      <label className="block text-sm">
        Evidence field
        <select
          className={selectClass}
          value={field}
          disabled={refreshing || pending}
          onChange={(event) =>
            setField(
              fields.some(([key]) => key === event.target.value)
                ? (event.target.value as Field)
                : '',
            )
          }
        >
          <option value="">Choose a saved field</option>
          {fields.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {field && (
        <>
          <Button
            variant="outline"
            disabled={refreshing || pending}
            onClick={() => setAttempt((value) => value + 1)}
          >
            Reload private receipts
          </Button>
          <ReceiptPicker
            key={field + ':' + attempt}
            scope={scope}
            field={field}
            refreshing={refreshing}
            refreshVersion={refreshVersion}
            pending={pending}
            onPendingChange={setPending}
          />
        </>
      )}
    </section>
  );
}

function ReceiptPicker({
  scope,
  field,
  refreshing,
  refreshVersion,
  pending,
  onPendingChange,
}: {
  scope: CaseScope;
  field: Field;
  refreshing: boolean;
  refreshVersion: number;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
}) {
  const [loaded, setLoaded] = useState<ReceiptList | 'unavailable'>();
  const [receiptId, setReceiptId] = useState('');
  const { caseId, entityId, fingerprint: caseFingerprint } = scope;
  useEffect(() => {
    let current = true;
    void loadReceipts({ caseId, entityId, fingerprint: caseFingerprint }, field).then(
      (result) => {
        if (current) setLoaded(result);
      },
      () => {
        if (current) setLoaded('unavailable');
      },
    );
    return () => {
      current = false;
    };
  }, [caseId, entityId, caseFingerprint, field]);
  if (loaded === 'unavailable')
    return (
      <p role="alert" className="text-sm">
        Private receipts unavailable for this saved field.
      </p>
    );
  if (!loaded)
    return (
      <p role="status" className="text-sm">
        Loading private receipts…
      </p>
    );
  if (!loaded.receipts.length)
    return <p className="text-sm">No current pending private receipt for this saved field.</p>;
  return (
    <div className="space-y-4">
      <label className="block text-sm">
        Private receipt
        <select
          className={selectClass}
          value={receiptId}
          disabled={refreshing || pending}
          onChange={(event) =>
            setReceiptId(
              loaded.receipts.some((receipt) => receipt.id === event.target.value)
                ? event.target.value
                : '',
            )
          }
        >
          <option value="">Choose one receipt</option>
          {loaded.receipts.map((receipt) => (
            <option key={receipt.id} value={receipt.id}>
              {receipt.source_title} ({receipt.id.slice(0, 8)})
            </option>
          ))}
        </select>
      </label>
      {loaded.hasMore && <p className="text-sm">Only the most recent 50 receipts are shown.</p>}
      {receiptId && (
        <ReceiptReview
          key={receiptId}
          scope={scope}
          field={field}
          receiptId={receiptId}
          list={loaded}
          onPendingChange={onPendingChange}
          refreshing={refreshing}
          refreshVersion={refreshVersion}
        />
      )}
    </div>
  );
}

function ReceiptReview({
  scope,
  field,
  receiptId,
  list,
  onPendingChange,
  refreshing,
  refreshVersion,
}: {
  scope: CaseScope;
  field: Field;
  receiptId: string;
  list: ReceiptList;
  onPendingChange: (pending: boolean) => void;
  refreshing: boolean;
  refreshVersion: number;
}) {
  const [result, setResult] = useState<Context | 'unavailable'>();
  const { caseId, entityId, fingerprint: caseFingerprint } = scope;
  useEffect(() => {
    let current = true;
    void loadContext(
      { caseId, entityId, fingerprint: caseFingerprint },
      field,
      receiptId,
      list,
    ).then(
      (context) => {
        if (current) setResult(context);
      },
      () => {
        if (current) setResult('unavailable');
      },
    );
    return () => {
      current = false;
    };
  }, [caseId, entityId, caseFingerprint, field, receiptId, list]);
  if (result === 'unavailable')
    return (
      <p role="alert" className="text-sm">
        Independent receipt review unavailable. Reload the case or choose a different receipt.
      </p>
    );
  if (!result)
    return (
      <p role="status" className="text-sm">
        Checking the exact receipt…
      </p>
    );
  return (
    <DecisionForm
      key={result.review_fingerprint}
      context={result}
      scope={scope}
      list={list}
      onPendingChange={onPendingChange}
      refreshing={refreshing}
      refreshVersion={refreshVersion}
    />
  );
}

function DecisionForm({
  context,
  scope,
  list,
  onPendingChange,
  refreshing,
  refreshVersion,
}: {
  context: Context;
  scope: CaseScope;
  list: ReceiptList;
  onPendingChange: (pending: boolean) => void;
  refreshing: boolean;
  refreshVersion: number;
}) {
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const [reason, setReason] = useState('');
  const [confirmedAt, setConfirmedAt] = useState<number | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'unconfirmed' | Outcome>(
    context.state === 'awaiting_independent_review' ? 'idle' : context.state,
  );
  const active = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const reasons = allowedReasons(context, outcome);
  const confirmed = confirmedAt === refreshVersion && !refreshing;
  const ready =
    state === 'idle' && !!outcome && reasons.some(([key]) => key === reason) && confirmed;

  async function save() {
    if (!ready || !outcome || inFlight.current) return;
    inFlight.current = true;
    onPendingChange(true);
    setState('saving');
    setConfirmedAt(null);
    try {
      const { data, error } = await untypedRpc('decide_personality_manual_receipt_review', {
        p_case_id: scope.caseId,
        p_receipt_id: context.receipt_id,
        p_case_fingerprint: scope.fingerprint,
        p_expected_review_fingerprint: context.review_fingerprint,
        p_outcome: outcome,
        p_reason: reason,
        p_confirmed: true,
      });
      const result = object(data);
      if (
        error ||
        result.scope !== privateScope ||
        result.receipt_id !== context.receipt_id ||
        result.state !== outcome ||
        typeof result.already_decided !== 'boolean' ||
        !active.current
      )
        throw new Error('Receipt decision could not be confirmed');
      const readback = await loadContext(scope, context.field_name, context.receipt_id, list);
      if (
        readback.state !== outcome ||
        !readback.decision_current ||
        readback.review_fingerprint !== context.review_fingerprint
      )
        throw new Error('Receipt decision could not be confirmed');
      if (active.current) setState(outcome);
    } catch {
      if (active.current) setState('unconfirmed');
    } finally {
      if (active.current) onPendingChange(false);
    }
  }

  return (
    <div className="space-y-4">
      <dl className="space-y-2 text-sm">
        <div>
          <dt className="text-muted-foreground">Exact saved person</dt>
          <dd className="break-words">
            {context.identity_snapshot.name} ({context.identity_snapshot.wikidata_qid}) ·{' '}
            {context.identity_snapshot.birth_date}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Entire saved field</dt>
          <dd className="whitespace-pre-wrap break-words">{context.field_value}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Source title and language</dt>
          <dd className="break-words">
            {context.source_title} · {context.source_language}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Source address (text only)</dt>
          <dd className="break-all select-text">{context.source_url}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Submitted source excerpts</dt>
          <dd className="space-y-2">
            {context.quote_excerpts.map((quote, index) => (
              <p key={index} className="whitespace-pre-wrap break-words">
                {quote}
              </p>
            ))}
          </dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">
        Check the original public source independently, not just the submitted excerpts. Check the
        exact identity and entire saved field, including any sensitive claims. No source address is
        fetched or previewed here. This decision does not establish image or publication rights.
      </p>
      {state === 'idle' && (
        <div className="space-y-4">
          <label className="block text-sm">
            Receipt decision
            <select
              className={selectClass}
              value={outcome}
              disabled={refreshing}
              onChange={(event) => {
                const next = event.target.value as Outcome;
                setOutcome(outcomes.includes(next) ? next : '');
                setReason('');
                setConfirmedAt(null);
              }}
            >
              <option value="">Choose a decision</option>
              <option value="accept_for_promotion">Accept for future promotion review</option>
              <option value="reject">Reject receipt</option>
              <option value="needs_changes">Needs changes</option>
            </select>
          </label>
          <label className="block text-sm">
            Review basis or reason
            <select
              className={selectClass}
              value={reason}
              disabled={!outcome || refreshing}
              onChange={(event) => {
                setReason(event.target.value);
                setConfirmedAt(null);
              }}
            >
              <option value="">Choose a reason</option>
              {reasons.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={confirmed}
              disabled={!outcome || !reason || refreshing}
              onChange={(event) => setConfirmedAt(event.target.checked ? refreshVersion : null)}
            />
            I am an independent human reviewer. I checked the actual public source, the exact person
            and the entire saved field, and I confirm this one receipt decision.
          </label>
          <Button type="button" onClick={() => void save()} disabled={!ready}>
            Record private receipt decision
          </Button>
        </div>
      )}
      {state === 'saving' && (
        <p role="status" className="text-sm">
          Recording and checking the private decision…
        </p>
      )}
      {state === 'unconfirmed' && (
        <p role="alert" className="text-sm">
          The decision could not be confirmed. It may have been saved. Reload the private receipts
          and current case before trying again.
        </p>
      )}
      {outcomes.includes(state as Outcome) && (
        <p role="status" className="text-sm">
          {state === 'accept_for_promotion'
            ? 'Private receipt accepted for a future promotion review.'
            : state === 'reject'
              ? 'Private receipt rejected.'
              : 'Private receipt needs changes.'}{' '}
          This is a receipt decision only. No verified source, claim or publication has changed.
          {context.state !== 'awaiting_independent_review' &&
            !context.decision_current &&
            ' This historical decision is no longer current.'}
        </p>
      )}
    </div>
  );
}
