import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { TrackLoader } from '@/components/transit/TrackLoader';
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
type Basis = 'identity' | 'activism' | 'allyship' | 'cultural_work' | null;
type Snapshot = {
  personality_id: string;
  field_name: Field;
  field_value: string;
  identity: Record<string, unknown>;
  fingerprint: string;
  record_version: string;
  visibility: string;
  review_status: string;
  verification_status: string;
  connection_basis: Basis;
};
type Receipt = {
  id: string;
  state: 'pending' | 'superseded' | 'rejected';
  stale: boolean;
  source_title: string;
  source_url: string;
  snapshot_fingerprint: string;
};
type ReceiptRead = {
  scope: string;
  snapshot: Snapshot;
  receipts: Receipt[];
  has_more: boolean;
};
type Submission = { id: string; state: string; scope: string; already_submitted: boolean };
const scope = 'private_pending_staff_evidence_only';
const basisByCategory: Record<string, Basis> = {
  community_member: 'identity',
  activist: 'activism',
  ally: 'allyship',
  representation: 'cultural_work',
};

const has = (record: Record<string, unknown>, key: string) =>
  Object.prototype.hasOwnProperty.call(record, key);

function matchesSnapshot(
  snapshot: Snapshot,
  record: Record<string, unknown>,
  entityId: string,
  field: Field,
) {
  const expectedBasis =
    field === 'lgbti_connection' || field === 'lgbti_details'
      ? basisByCategory[String(record.lgbti_connection)]
      : null;
  return (
    snapshot?.personality_id === entityId &&
    record.id === entityId &&
    snapshot.field_name === field &&
    typeof snapshot.field_value === 'string' &&
    snapshot.field_value === record[field] &&
    typeof snapshot.fingerprint === 'string' &&
    /^[a-f0-9]{64}$/.test(snapshot.fingerprint) &&
    typeof snapshot.record_version === 'string' &&
    /^\d+$/.test(snapshot.record_version) &&
    !!snapshot.identity &&
    ['name', 'wikidata_qid', 'birth_date'].every(
      (key) =>
        has(record, key) && has(snapshot.identity, key) && snapshot.identity[key] === record[key],
    ) &&
    (['visibility', 'review_status', 'verification_status'] as const).every(
      (key) => has(record, key) && snapshot[key] === record[key],
    ) &&
    expectedBasis !== undefined &&
    snapshot.connection_basis === expectedBasis
  );
}
function eligibleRecord(record: Record<string, unknown>) {
  const personhood = (record.enrichment_status as { personhood?: { verdict?: string } } | null)
    ?.personhood;
  return (
    personhood?.verdict !== 'non_person' &&
    ['private', 'draft'].includes(String(record.visibility)) &&
    ['pending', 'approved', 'manually_verified'].includes(String(record.review_status)) &&
    record.verification_status === 'pending' &&
    typeof record.wikidata_qid === 'string' &&
    /^Q[1-9]\d*$/.test(record.wikidata_qid) &&
    record.is_adult === false &&
    record.duplicate_of_id === null &&
    record.sanctions_status === null
  );
}
const hasControl = (raw: string) =>
  Array.from(raw).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);

function validSourceUrl(raw: string) {
  if (
    !raw.startsWith('https://') ||
    hasControl(raw) ||
    /[?#@<>\s\\]/.test(raw) ||
    raw.length < 12 ||
    raw.length > 2048 ||
    /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c|23|3f|25)/i.test(raw)
  )
    return false;
  const rawHost = /^https:\/\/([^/]+)(\/[^?#]*)?$/.exec(raw)?.[1]?.toLowerCase();
  if (
    !rawHost ||
    !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(rawHost) ||
    /%/.test(raw.replace(/%[a-f0-9]{2}/gi, ''))
  )
    return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname === rawHost &&
      !/(^|\.)(localhost|local|internal|invalid|test|example|onion|home|lan|corp|arpa)$/.test(
        url.hostname,
      ) &&
      !/(^|\.)example\.(com|net|org)$/.test(url.hostname) &&
      /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(url.hostname)
    );
  } catch {
    return false;
  }
}

async function readReceipts(entityId: string, field: Field) {
  const { data, error } = await untypedRpc<ReceiptRead>('get_personality_manual_receipts', {
    p_personality_id: entityId,
    p_field_name: field,
  });
  if (error || data?.scope !== scope || !data.snapshot || !Array.isArray(data.receipts))
    throw new Error('Evidence intake unavailable.');
  // Keep only the scoped UI fields in local state, not other raw receipt fields.
  return {
    scope: data.scope,
    snapshot: data.snapshot,
    has_more: data.has_more,
    receipts: data.receipts.map(
      ({ id, state, stale, source_title, source_url, snapshot_fingerprint }) => ({
        id,
        state,
        stale,
        source_title,
        source_url,
        snapshot_fingerprint,
      }),
    ),
  };
}

export function PersonalityManualReceipts({
  entityId,
  savedRecord,
  dirty,
  refresh,
  canManageEvidence,
}: {
  entityId: string;
  savedRecord: Record<string, unknown>;
  dirty: boolean;
  refresh: () => Promise<void>;
  canManageEvidence: boolean;
}) {
  if (!canManageEvidence || !eligibleRecord(savedRecord)) return null;
  if (dirty)
    return <p className="text-sm">Save or discard current edits before adding source evidence.</p>;
  return (
    <ManualReceiptFieldPicker
      key={entityId}
      entityId={entityId}
      savedRecord={savedRecord}
      refresh={refresh}
    />
  );
}
function ManualReceiptFieldPicker({
  entityId,
  savedRecord,
  refresh,
}: {
  entityId: string;
  savedRecord: Record<string, unknown>;
  refresh: () => Promise<void>;
}) {
  const [field, setField] = useState<Field | ''>('');
  return (
    <section className="mt-6 space-y-4" aria-label="Private manual source evidence">
      <h2 className="text-headline font-bold">Add private source evidence</h2>
      <p className="text-sm">
        Record a short, exact excerpt from a public source for one saved field. This is pending
        staff evidence only. It does not verify sources, approve an image, request review, or
        publish anything. Source URLs are not fetched or previewed.
      </p>
      <label className="block text-sm">
        Evidence field
        <select
          className="block h-10 w-full rounded-element border border-input bg-surface-container-high px-4 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={field}
          onChange={(event) => {
            const value = event.target.value;
            setField(fields.some(([key]) => key === value) ? (value as Field) : '');
          }}
        >
          <option value="">Choose a saved field</option>
          {fields
            .filter(
              ([key]) => typeof savedRecord[key] === 'string' && String(savedRecord[key]).trim(),
            )
            .map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
        </select>
      </label>
      {field && (
        <ReceiptPane
          key={field}
          entityId={entityId}
          field={field}
          savedRecord={savedRecord}
          refresh={refresh}
        />
      )}
    </section>
  );
}

function ReceiptPane({
  entityId,
  field,
  savedRecord,
  refresh,
}: {
  entityId: string;
  field: Field;
  savedRecord: Record<string, unknown>;
  refresh: () => Promise<void>;
}) {
  const [load, setLoad] = useState<{ data?: ReceiptRead; error?: true }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void readReceipts(entityId, field).then(
      (data) => {
        if (current) setLoad({ data });
      },
      () => {
        if (current) setLoad({ error: true });
      },
    );
    return () => {
      current = false;
    };
  }, [entityId, field, attempt]);
  if (load.error)
    return (
      <p role="alert" className="text-sm">
        Evidence intake is unavailable for this saved field.
      </p>
    );
  if (!load.data) return <TrackLoader size={22} label="Checking the saved evidence field" />;
  if (!matchesSnapshot(load.data.snapshot, savedRecord, entityId, field))
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm">
          The saved field changed. Refresh before adding evidence.
        </p>
        <Button
          variant="outline"
          onClick={() => {
            setLoad({});
            void refresh().then(
              () => setAttempt((value) => value + 1),
              () => setLoad({ error: true }),
            );
          }}
        >
          Refresh saved field
        </Button>
      </div>
    );
  return (
    <ReceiptForm
      key={load.data.snapshot.fingerprint}
      data={load.data}
      entityId={entityId}
      field={field}
      savedRecord={savedRecord}
    />
  );
}

function ReceiptForm({
  data,
  entityId,
  field,
  savedRecord,
}: {
  data: ReceiptRead;
  entityId: string;
  field: Field;
  savedRecord: Record<string, unknown>;
}) {
  const formId = useId();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('');
  const [quote, setQuote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const snapshot = data.snapshot;
  const valid =
    confirmed &&
    validSourceUrl(url.trim()) &&
    title.trim().length >= 3 &&
    title.trim().length <= 250 &&
    !/[<>]/.test(title) &&
    !hasControl(title) &&
    /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(language.trim()) &&
    quote.trim().length >= 5 &&
    quote.trim().length <= 1000 &&
    !hasControl(quote.replace(/[\n\r\t]/g, '')) &&
    !/[<>]/.test(quote) &&
    matchesSnapshot(snapshot, savedRecord, entityId, field);
  const submitting = useRef(false);
  const [submission, setSubmission] = useState<
    | { state: 'idle' | 'pending' }
    | { state: 'confirmed'; readback: ReceiptRead }
    | { state: 'error'; message: string }
  >({ state: 'idle' });
  const pending = submission.state === 'pending';
  const submitted = submission.state === 'confirmed';
  const errorMessage = submission.state === 'error' ? submission.message : '';
  const readbackData = submission.state === 'confirmed' ? submission.readback : null;
  async function submit() {
    if (
      submitting.current ||
      submission.state !== 'idle' ||
      !valid ||
      !matchesSnapshot(snapshot, savedRecord, entityId, field)
    )
      return;
    submitting.current = true;
    setSubmission({ state: 'pending' });
    try {
      const { data: result, error } = await untypedRpc<Submission>(
        'submit_personality_manual_receipt',
        {
          p_personality_id: entityId,
          p_field_name: field,
          p_expected_fingerprint: snapshot.fingerprint,
          p_source_url: url.trim(),
          p_source_title: title.trim(),
          p_source_language: language.trim(),
          p_quote_excerpts: [quote.trim()],
          p_connection_basis: snapshot.connection_basis,
        },
      );
      if (error || result?.scope !== scope || result.state !== 'pending' || !result.id)
        throw new Error('Receipt could not be confirmed. Refresh the saved field before retrying.');
      // The SQL receipt normalizes only the DNS host, not the source path.
      const expectedUrl = url
        .trim()
        .replace(/^https:\/\/([^/]+)/, (_, host: string) => 'https://' + host.toLowerCase());
      const readback = await readReceipts(entityId, field).catch(() => null);
      if (
        !readback ||
        !matchesSnapshot(readback.snapshot, savedRecord, entityId, field) ||
        readback.snapshot.fingerprint !== snapshot.fingerprint ||
        !readback.receipts.some(
          (item) =>
            item.id === result.id &&
            item.state === 'pending' &&
            item.stale === false &&
            item.snapshot_fingerprint === snapshot.fingerprint &&
            item.source_title === title.trim() &&
            item.source_url === expectedUrl,
        )
      )
        throw new Error(
          'Receipt may have been submitted, but is not confirmed current. Refresh before retrying.',
        );
      setSubmission({ state: 'confirmed', readback });
    } catch (error) {
      setSubmission({
        state: 'error',
        message: error instanceof Error ? error.message : 'Receipt could not be confirmed.',
      });
    } finally {
      submitting.current = false;
    }
  }
  const locked = submission.state !== 'idle';
  const receipts = readbackData?.receipts ?? data.receipts;
  return (
    <div className="space-y-4">
      <p className="text-sm font-medium">Exact saved field</p>
      <p className="whitespace-pre-wrap break-words text-sm">{snapshot.field_value}</p>
      {snapshot.connection_basis && (
        <p className="text-sm">Required basis: {snapshot.connection_basis}</p>
      )}
      <p className="text-sm">
        {receipts.length} existing private receipt(s)
        {(readbackData ?? data).has_more ? ' (more exist)' : ''}.
      </p>
      {receipts.map((receipt) => (
        <p key={receipt.id} className="text-sm break-words">
          {receipt.source_title}: {receipt.stale ? 'stale' : receipt.state}
          <br />
          {receipt.source_url}
        </p>
      ))}
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!locked && valid) void submit();
        }}
      >
        <label className="block space-y-2 text-sm" htmlFor={formId + '-url'}>
          <span>Public source URL</span>
          <Input
            id={formId + '-url'}
            type="text"
            value={url}
            maxLength={2048}
            onChange={(event) => {
              setUrl(event.target.value);
              setConfirmed(false);
            }}
            disabled={locked}
            autoComplete="off"
            required
          />
        </label>
        <label className="block space-y-2 text-sm" htmlFor={formId + '-title'}>
          <span>Source title</span>
          <Input
            id={formId + '-title'}
            value={title}
            maxLength={250}
            onChange={(event) => {
              setTitle(event.target.value);
              setConfirmed(false);
            }}
            disabled={locked}
            required
          />
        </label>
        <label className="block space-y-2 text-sm" htmlFor={formId + '-language'}>
          <span>Source language (e.g. en, de)</span>
          <Input
            id={formId + '-language'}
            value={language}
            maxLength={12}
            onChange={(event) => {
              setLanguage(event.target.value);
              setConfirmed(false);
            }}
            disabled={locked}
            required
          />
        </label>
        <label className="block space-y-2 text-sm" htmlFor={formId + '-quote'}>
          <span>Exact public excerpt</span>
          <Textarea
            id={formId + '-quote'}
            value={quote}
            rows={4}
            maxLength={1000}
            onChange={(event) => {
              setQuote(event.target.value);
              setConfirmed(false);
            }}
            disabled={locked}
            required
          />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            disabled={locked}
          />
          I checked the exact public person, source, saved field and verbatim excerpt. I am not
          inferring an identity or claiming verification.
        </label>
        <Button type="submit" loading={pending} disabled={!valid || locked}>
          {pending ? 'Submitting evidence…' : 'Submit pending source receipt'}
        </Button>
      </form>
      {errorMessage && (
        <p role="alert" className="text-sm">
          {errorMessage}
        </p>
      )}
      {submitted && (
        <p role="status" className="text-sm">
          Pending source receipt confirmed. The profile remains nonpublic; no source has been
          verified.
        </p>
      )}
    </div>
  );
}
