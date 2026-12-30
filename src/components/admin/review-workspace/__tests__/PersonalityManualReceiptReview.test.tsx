import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewCaseDetails } from '@/hooks/useReviewCase';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { PersonalityManualReceiptReview } from '../PersonalityManualReceiptReview';

const actor = '00000000-0000-4000-8000-000000000001';
const entity = '00000000-0000-4000-8000-000000000011';
const caseId = '00000000-0000-4000-8000-000000000021';
const receiptId = '00000000-0000-4000-8000-000000000031';
const otherReceipt = '00000000-0000-4000-8000-000000000032';
const caseFingerprint = 'a'.repeat(32);
const receiptFingerprint = 'b'.repeat(64);
const reviewFingerprint = 'c'.repeat(64);
const mock = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: { user: { id: '', is_anonymous: false }, loading: false },
  roles: { isAdmin: true, loading: false, userRoles: [] as { user_id: string; role: string }[] },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mock.auth }));
vi.mock('@/hooks/useAdminRoles', () => ({ useAdminRoles: () => mock.roles }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: mock.rpc }));

const member: ReviewItem = {
  id: entity,
  queue_type: 'personality-publication',
  content_type: 'personalities',
  entity_id: entity,
  entity_table: 'personalities',
  title: 'Synthetic person',
  subtitle: 'Held',
  status: 'pending',
  confidence_score: null,
  created_at: '2026-01-01',
  source: 'personality-publication',
  has_diff: false,
  reporter_id: null,
  meta: {},
  source_label: 'Personality publication',
  risk: 'safety',
  overdue: false,
  public_impact: true,
  can_reopen: false,
};
function caseData(): ReviewCaseDetails {
  return {
    id: caseId,
    family: 'record',
    fingerprint: caseFingerprint,
    members: [member],
    research: null,
    item: {
      ...member,
      id: caseId,
      queue_type: 'review-case',
      meta: {
        original_queue_type: 'personality-publication',
        original_item_id: entity,
        review_case: {
          id: caseId,
          family: 'record',
          fingerprint: caseFingerprint,
          stage: 'ready',
          member_count: 1,
        },
      },
    },
  };
}
const list = (field = 'lgbti_connection') => ({
  scope: 'private_pending_staff_evidence_only',
  snapshot: {
    personality_id: entity,
    field_name: field,
    visibility: 'private',
    verification_status: 'pending',
    fingerprint: receiptFingerprint,
    record_version: '5',
    field_value: 'Synthetic field',
  },
  receipts: [
    {
      id: receiptId,
      state: 'pending',
      stale: false,
      snapshot_fingerprint: receiptFingerprint,
      source_title: 'Synthetic source one',
    },
    {
      id: otherReceipt,
      state: 'pending',
      stale: false,
      snapshot_fingerprint: receiptFingerprint,
      source_title: 'Synthetic source two',
    },
    {
      id: '00000000-0000-4000-8000-000000000033',
      state: 'pending',
      stale: true,
      snapshot_fingerprint: receiptFingerprint,
      source_title: 'Stale source',
    },
  ],
  has_more: false,
});
const context = (id = receiptId, state = 'awaiting_independent_review') => ({
  scope: 'private_receipt_decision_only',
  case_id: caseId,
  case_fingerprint: caseFingerprint,
  personality_id: entity,
  receipt_id: id,
  field_name: 'lgbti_connection',
  field_value: 'Synthetic field',
  identity_snapshot: {
    name: 'Synthetic person',
    wikidata_qid: 'Q123456',
    birth_date: '1980-01-01',
  },
  source_url: 'https://foundation.invalid/synthetic',
  source_title: 'Synthetic source',
  source_language: 'en',
  quote_excerpts: ['Synthetic test fixture.'],
  connection_basis: 'identity',
  historical_person: false,
  receipt_snapshot_fingerprint: receiptFingerprint,
  record_version: '5',
  case_version: '6',
  publication_fingerprint: 'd'.repeat(64),
  review_fingerprint: reviewFingerprint,
  state,
  decision_current: state !== 'awaiting_independent_review',
});
const result = (data: unknown) => ({ data, error: null });
let decisionState = 'awaiting_independent_review';
const writes = () =>
  mock.rpc.mock.calls.filter(([name]) => name === 'decide_personality_manual_receipt_review');
const defaults = {
  caseId,
  unavailable: false,
  busy: false,
  refreshing: false,
  refreshVersion: 100,
};
const panel = (data = caseData(), overrides: Partial<typeof defaults> = {}) => (
  <PersonalityManualReceiptReview data={data} {...defaults} {...overrides} />
);
async function selectReceipt(id = receiptId) {
  fireEvent.change(screen.getByLabelText('Evidence field'), {
    target: { value: 'lgbti_connection' },
  });
  fireEvent.change(await screen.findByLabelText('Private receipt'), { target: { value: id } });
}
async function openForm(id = receiptId) {
  await selectReceipt(id);
  await screen.findByLabelText('Receipt decision');
}
function choose(outcome = 'accept_for_promotion', reason = 'public_first_person') {
  fireEvent.change(screen.getByLabelText('Receipt decision'), { target: { value: outcome } });
  fireEvent.change(screen.getByLabelText('Review basis or reason'), { target: { value: reason } });
}
const submit = () => screen.getByRole('button', { name: 'Record private receipt decision' });
const attestation = () => screen.getByRole('checkbox');
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  decisionState = 'awaiting_independent_review';
  mock.auth = { user: { id: actor, is_anonymous: false }, loading: false };
  mock.roles = { isAdmin: true, loading: false, userRoles: [{ user_id: actor, role: 'admin' }] };
  mock.rpc.mockReset();
  mock.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === 'get_personality_manual_receipts') return result(list(String(args.p_field_name)));
    if (name === 'get_personality_manual_receipt_review')
      return result(context(String(args.p_receipt_id), decisionState));
    if (name === 'decide_personality_manual_receipt_review') {
      decisionState = String(args.p_outcome);
      return result({
        scope: 'private_receipt_decision_only',
        state: decisionState,
        receipt_id: args.p_receipt_id,
        already_decided: false,
      });
    }
    throw new Error('Unexpected RPC');
  });
});
afterEach(cleanup);
describe('independent private personality receipt review', () => {
  it('mounts only the exact single ready native publication case; no field selection no source RPC', () => {
    const data = caseData();
    const { rerender } = render(panel(data));
    expect(screen.getByLabelText('Evidence field')).toBeTruthy();
    expect(mock.rpc).not.toHaveBeenCalled();
    for (const bad of [
      { ...data, id: entity },
      { ...data, fingerprint: 'bad' },
      { ...data, family: 'venue' as const },
      { ...data, item: undefined },
      { ...data, members: [member, member] },
      { ...data, members: [{ ...member, queue_type: 'general-review' }] },
      { ...data, members: [{ ...member, status: 'rejected' }] },
      {
        ...data,
        item: {
          ...data.item!,
          meta: {
            ...data.item!.meta,
            review_case: {
              id: caseId,
              family: 'record',
              fingerprint: caseFingerprint,
              stage: 'blocked',
              member_count: 1,
            },
          },
        },
      },
    ]) {
      rerender(panel(bad));
      expect(screen.queryByLabelText('Evidence field')).toBeNull();
    }
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it('moderator, stale prior actor role, anonymous and loading identities cannot access receipts', () => {
    const { rerender } = render(panel());
    mock.roles = {
      isAdmin: false,
      loading: false,
      userRoles: [{ user_id: actor, role: 'moderator' }],
    };
    rerender(panel());
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    mock.roles = { isAdmin: true, loading: false, userRoles: [{ user_id: entity, role: 'admin' }] };
    rerender(panel());
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    mock.roles.userRoles = [{ user_id: actor, role: 'admin' }];
    mock.auth.user.is_anonymous = true;
    rerender(panel());
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    mock.auth.user.is_anonymous = false;
    mock.auth.loading = true;
    rerender(panel());
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it('exact pending scope; source is inert text and no automatic link, image or external request', async () => {
    render(panel());
    await openForm();
    expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_personality_manual_receipts',
      'get_personality_manual_receipt_review',
    ]);
    expect(mock.rpc).toHaveBeenCalledWith('get_personality_manual_receipt_review', {
      p_case_id: caseId,
      p_receipt_id: receiptId,
      p_case_fingerprint: caseFingerprint,
    });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText('Stale source')).toBeNull();
    expect(screen.queryByRole('button', { name: /publish/i })).toBeNull();
  });
  it('self review/unknown submitter server denial hides decisions and does not expose raw error', async () => {
    mock.rpc.mockImplementation(async (name: string) =>
      name === 'get_personality_manual_receipts'
        ? result(list())
        : { data: null, error: { message: 'private backend detail' } },
    );
    render(panel());
    await selectReceipt();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Independent receipt review unavailable',
    );
    expect(screen.queryByText('private backend detail')).toBeNull();
    expect(screen.queryByLabelText('Receipt decision')).toBeNull();
    expect(writes()).toHaveLength(0);
  });
  it('wrong entity/readback, stale snapshot or wrong case scope cannot expose a decision', async () => {
    for (const bad of [
      { ...context(), personality_id: caseId },
      { ...context(), case_id: entity },
      { ...context(), case_fingerprint: 'e'.repeat(32) },
      { ...context(), receipt_id: otherReceipt },
      { ...context(), receipt_snapshot_fingerprint: 'e'.repeat(64) },
      { ...context(), scope: 'incorrect' },
    ]) {
      mock.rpc.mockImplementation(async (name: string) =>
        name === 'get_personality_manual_receipts' ? result(list()) : result(bad),
      );
      const mounted = render(panel());
      await selectReceipt();
      await screen.findByRole('alert');
      expect(screen.queryByLabelText('Receipt decision')).toBeNull();
      mounted.unmount();
    }
    expect(writes()).toHaveLength(0);
  });
  it('identity reasons restricted, explicit human acknowledgement required; changing reason or decision clears it', async () => {
    render(panel());
    await openForm();
    choose();
    expect(
      screen.queryByRole('option', { name: 'Official public professional source' }),
    ).toBeNull();
    expect(screen.queryByRole('option', { name: 'Authoritative historical evidence' })).toBeNull();
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(attestation());
    expect((submit() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Receipt decision'), { target: { value: 'reject' } });
    expect((attestation() as HTMLInputElement).checked).toBe(false);
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Review basis or reason'), {
      target: { value: 'not_public' },
    });
    fireEvent.click(attestation());
    expect((submit() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Review basis or reason'), {
      target: { value: 'wrong_person' },
    });
    expect((attestation() as HTMLInputElement).checked).toBe(false);
    expect(writes()).toHaveLength(0);
  });
  it('routine case refresh invalidates attestation and no automatic mutation or extra source read occurs', async () => {
    const { rerender } = render(panel());
    await openForm();
    choose();
    fireEvent.click(attestation());
    expect((submit() as HTMLButtonElement).disabled).toBe(false);
    rerender(panel(caseData(), { refreshing: true }));
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    rerender(panel(caseData(), { refreshVersion: 200 }));
    expect((attestation() as HTMLInputElement).checked).toBe(false);
    expect((submit() as HTMLButtonElement).disabled).toBe(true);
    expect(mock.rpc).toHaveBeenCalledTimes(2);
  });
  it('selection race: delayed first receipt does not replace second exact receipt', async () => {
    const first = deferred<ReturnType<typeof result>>();
    mock.rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name === 'get_personality_manual_receipts') return Promise.resolve(result(list()));
      if (args.p_receipt_id === receiptId) return first.promise;
      return Promise.resolve(result(context(otherReceipt)));
    });
    render(panel());
    await selectReceipt();
    fireEvent.change(await screen.findByLabelText('Private receipt'), {
      target: { value: otherReceipt },
    });
    await screen.findByLabelText('Receipt decision');
    await act(async () => first.resolve(result(context(receiptId))));
    choose();
    fireEvent.click(attestation());
    fireEvent.click(submit());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0][1].p_receipt_id).toBe(otherReceipt);
  });
  it('confirmed exact acceptance is only a private receipt decision, exact one write and one protected readback', async () => {
    render(panel());
    await openForm();
    choose();
    fireEvent.click(attestation());
    fireEvent.click(submit());
    expect(
      (await screen.findByText(/Private receipt accepted for a future promotion review/))
        .textContent,
    ).toContain('No verified source, claim or publication has changed');
    expect(writes()).toEqual([
      [
        'decide_personality_manual_receipt_review',
        {
          p_case_id: caseId,
          p_receipt_id: receiptId,
          p_case_fingerprint: caseFingerprint,
          p_expected_review_fingerprint: reviewFingerprint,
          p_outcome: 'accept_for_promotion',
          p_reason: 'public_first_person',
          p_confirmed: true,
        },
      ],
    ]);
    expect(
      mock.rpc.mock.calls.filter(([name]) => name === 'get_personality_manual_receipt_review'),
    ).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /record private receipt decision/i })).toBeNull();
  });
  it('write race blocks selector/reload and double click until exact readback', async () => {
    const pending = deferred<ReturnType<typeof result>>();
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_personality_manual_receipts') return result(list());
      if (name === 'get_personality_manual_receipt_review')
        return result(context(receiptId, decisionState));
      return pending.promise;
    });
    render(panel());
    await openForm();
    choose();
    fireEvent.click(attestation());
    fireEvent.click(submit());
    expect((screen.getByLabelText('Evidence field') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Private receipt') as HTMLButtonElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Reload private receipts' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(writes()).toHaveLength(1);
    decisionState = 'accept_for_promotion';
    await act(async () =>
      pending.resolve(
        result({
          scope: 'private_receipt_decision_only',
          state: decisionState,
          receipt_id: receiptId,
          already_decided: false,
        }),
      ),
    );
    await screen.findByText(/Private receipt accepted/);
    expect((screen.getByLabelText('Private receipt') as HTMLButtonElement).disabled).toBe(false);
  });
  it('malformed write result or stale readback never reports success and does not retry', async () => {
    for (const mismatch of ['response', 'readback']) {
      let reads = 0;
      mock.rpc.mockImplementation(async (name: string) => {
        if (name === 'get_personality_manual_receipts') return result(list());
        if (name === 'get_personality_manual_receipt_review') {
          reads += 1;
          return result(
            reads === 1
              ? context()
              : { ...context(receiptId, 'accept_for_promotion'), decision_current: false },
          );
        }
        return result({
          scope: 'private_receipt_decision_only',
          state: 'accept_for_promotion',
          receipt_id: mismatch === 'response' ? otherReceipt : receiptId,
          already_decided: false,
        });
      });
      const mounted = render(panel());
      await openForm();
      choose();
      fireEvent.click(attestation());
      fireEvent.click(submit());
      expect((await screen.findByRole('alert')).textContent).toContain(
        'The decision could not be confirmed',
      );
      expect(screen.queryByText(/Private receipt accepted/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Record private receipt decision' })).toBeNull();
      mounted.unmount();
    }
    expect(writes()).toHaveLength(2);
  });
  it('terminal historical decision cannot be reopened; no mutation', async () => {
    decisionState = 'reject';
    render(panel());
    await selectReceipt();
    await screen.findByText(/Private receipt rejected/);
    expect(screen.queryByLabelText('Receipt decision')).toBeNull();
    expect(writes()).toHaveLength(0);
  });
  it('role or native case change while receipt loading discards old source and no new mutation', async () => {
    const pending = deferred<ReturnType<typeof result>>();
    mock.rpc.mockImplementation(async (name: string) =>
      name === 'get_personality_manual_receipts' ? result(list()) : pending.promise,
    );
    const { rerender } = render(panel());
    await selectReceipt();
    mock.roles = { isAdmin: false, loading: false, userRoles: [] };
    rerender(panel());
    await act(async () => pending.resolve(result(context())));
    expect(screen.queryByLabelText('Receipt decision')).toBeNull();
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    expect(writes()).toHaveLength(0);
  });

  it('lost role mid-write discards response without a second protected read or success claim', async () => {
    const pending = deferred<ReturnType<typeof result>>();
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_personality_manual_receipts') return result(list());
      if (name === 'get_personality_manual_receipt_review') return result(context());
      return pending.promise;
    });
    const { rerender } = render(panel());
    await openForm();
    choose();
    fireEvent.click(attestation());
    fireEvent.click(submit());
    mock.roles = { isAdmin: false, loading: false, userRoles: [] };
    rerender(panel());
    await act(async () =>
      pending.resolve(
        result({
          scope: 'private_receipt_decision_only',
          receipt_id: receiptId,
          state: 'accept_for_promotion',
          already_decided: false,
        }),
      ),
    );
    expect(screen.queryByText(/Private receipt accepted/)).toBeNull();
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    expect(
      mock.rpc.mock.calls.filter(([name]) => name === 'get_personality_manual_receipt_review'),
    ).toHaveLength(1);
    expect(writes()).toHaveLength(1);
  });
  it('wrong field-list snapshot and native unavailable/busy case cannot expose receipt decisions', async () => {
    mock.rpc.mockImplementation(async () =>
      result({
        ...list(),
        snapshot: { ...list().snapshot, personality_id: caseId },
      }),
    );
    const { rerender } = render(panel());
    fireEvent.change(screen.getByLabelText('Evidence field'), {
      target: { value: 'lgbti_connection' },
    });
    await screen.findByRole('alert');
    expect(screen.queryByLabelText('Private receipt')).toBeNull();
    rerender(panel(caseData(), { unavailable: true }));
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    rerender(panel(caseData(), { busy: true }));
    expect(screen.queryByLabelText('Evidence field')).toBeNull();
    expect(mock.rpc).toHaveBeenCalledTimes(1);
  });
});
