/** @vitest-environment jsdom */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PersonalityManualReceipts } from '../PersonalityManualReceipts';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
const scope = 'private_pending_staff_evidence_only';
const fingerprint = 'a'.repeat(64);
const saved = {
  id: 'synthetic-person',
  name: 'Synthetic artist',
  wikidata_qid: 'Q100001',
  birth_date: null,
  is_adult: false,
  duplicate_of_id: null,
  sanctions_status: null,
  visibility: 'private',
  verification_status: 'pending',
  review_status: 'approved',
  description: 'Synthetic career',
  bio: 'Synthetic biography',
  lgbti_connection: 'representation',
  lgbti_details: 'Synthetic representation',
  profession: 'Musician',
  pronouns: null,
};
const snapshot = {
  personality_id: saved.id,
  field_name: 'description',
  field_value: saved.description,
  identity: {
    name: saved.name,
    wikidata_qid: saved.wikidata_qid,
    birth_date: null,
  },
  fingerprint,
  record_version: '0',
  visibility: 'private',
  review_status: 'approved',
  verification_status: 'pending',
  connection_basis: null,
};
const initial = { scope, snapshot, receipts: [], has_more: false };
const pending = {
  id: 'synthetic-receipt',
  state: 'pending',
  scope,
  already_submitted: false,
};
const actualReceipt = {
  id: pending.id,
  state: 'pending',
  stale: false,
  source_title: 'Interview',
  source_url: 'https://music-foundation.org/synthetic/artist',
  snapshot_fingerprint: fingerprint,
};
const mount = (record: Record<string, unknown> = saved, dirty = false) =>
  render(
    <PersonalityManualReceipts
      canManageEvidence={true}
      entityId={String(record.id)}
      savedRecord={record}
      dirty={dirty}
      refresh={vi.fn().mockResolvedValue(undefined)}
    />,
  );
function select(field = 'description') {
  fireEvent.change(screen.getByRole('combobox'), { target: { value: field } });
}
async function fill(url = 'https://music-foundation.org/synthetic/artist') {
  const button = await screen.findByRole('button', {
    name: 'Submit pending source receipt',
  });
  fireEvent.change(screen.getByLabelText('Public source URL'), {
    target: { value: url },
  });
  fireEvent.change(screen.getByLabelText('Source title'), {
    target: { value: 'Interview' },
  });
  fireEvent.change(screen.getByLabelText('Source language (e.g. en, de)'), {
    target: { value: 'en' },
  });
  fireEvent.change(screen.getByLabelText('Exact public excerpt'), {
    target: { value: 'A fictional public evidence quote.' },
  });
  return button as HTMLButtonElement;
}

describe('private pending personality receipt UI', () => {
  beforeEach(() => rpc.mockReset());
  afterEach(cleanup);

  it('requires manual field selection and confirmation, exact snapshot and confirmed pending readback only', async () => {
    rpc
      .mockResolvedValueOnce({ data: initial, error: null })
      .mockResolvedValueOnce({ data: pending, error: null })
      .mockResolvedValueOnce({
        data: { ...initial, receipts: [actualReceipt] },
        error: null,
      });
    mount();
    expect(rpc).not.toHaveBeenCalled();
    select();
    const button = await fill();
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await screen.findByText(/Pending source receipt confirmed/);
    expect(rpc.mock.calls).toEqual([
      [
        'get_personality_manual_receipts',
        { p_personality_id: saved.id, p_field_name: 'description' },
      ],
      [
        'submit_personality_manual_receipt',
        {
          p_personality_id: saved.id,
          p_field_name: 'description',
          p_expected_fingerprint: fingerprint,
          p_source_url: 'https://music-foundation.org/synthetic/artist',
          p_source_title: 'Interview',
          p_source_language: 'en',
          p_quote_excerpts: ['A fictional public evidence quote.'],
          p_connection_basis: null,
        },
      ],
      [
        'get_personality_manual_receipts',
        { p_personality_id: saved.id, p_field_name: 'description' },
      ],
    ]);
    expect(button.disabled).toBe(true);
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('does not render intake for public, archived, verified, adult, duplicate, sanctioned or malformed identity', () => {
    for (const patch of [
      { visibility: 'public' },
      { review_status: 'archived' },
      { verification_status: 'verified' },
      { is_adult: true },
      { duplicate_of_id: 'other' },
      { sanctions_status: 'hold' },
      { wikidata_qid: 'invalid' },
      { enrichment_status: { personhood: { verdict: 'non_person' } } },
    ]) {
      mount({ ...saved, ...patch });
      expect(screen.queryByRole('combobox')).toBeNull();
      cleanup();
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it('shows only save/discard when dirty and never requests a snapshot', () => {
    mount(saved, true);
    expect(screen.getByText(/Save or discard/)).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
  it('fails closed on stale field, wrong identity, other record, invalid fingerprint and denied staff read', async () => {
    for (const patch of [
      { field_value: 'Different' },
      { identity: { ...snapshot.identity, birth_date: '1980-01-01' } },
      { personality_id: 'other' },
      { fingerprint: 'bad' },
    ]) {
      rpc.mockResolvedValueOnce({
        data: { ...initial, snapshot: { ...snapshot, ...patch } },
        error: null,
      });
      mount();
      select();
      await screen.findByRole('alert');
      expect(screen.queryByRole('button', { name: 'Submit pending source receipt' })).toBeNull();
      cleanup();
    }
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'Unauthorized' },
    });
    mount();
    select();
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Submit pending source receipt' })).toBeNull();
  });
  it('never marks pending on rejected submit or missing/stale readback', async () => {
    for (const outcome of [
      { data: null, error: { message: 'stale' } },
      { data: pending, error: null },
    ]) {
      rpc
        .mockResolvedValueOnce({ data: initial, error: null })
        .mockResolvedValueOnce(outcome)
        .mockResolvedValueOnce({
          data: { ...initial, receipts: [{ ...actualReceipt, stale: true }] },
          error: null,
        });
      mount();
      select();
      const b = await fill();
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(b);
      await screen.findByRole('alert');
      expect(screen.queryByText(/Pending source receipt confirmed/)).toBeNull();
      expect(b.disabled).toBe(true);
      cleanup();
      rpc.mockReset();
    }
  });
  it('uses exact saved connection basis and resets form on change of field', async () => {
    rpc
      .mockResolvedValueOnce({ data: initial, error: null })
      .mockResolvedValueOnce({
        data: {
          ...initial,
          snapshot: {
            ...snapshot,
            field_name: 'lgbti_details',
            field_value: saved.lgbti_details,
            connection_basis: 'cultural_work',
          },
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { message: 'synthetic stop' },
      });
    mount();
    select();
    await fill();
    fireEvent.click(screen.getByRole('checkbox'));
    select('lgbti_details');
    const b = (await screen.findByRole('button', {
      name: 'Submit pending source receipt',
    })) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(screen.getByText('Required basis: cultural_work')).toBeTruthy();
    await fill();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(b);
    await waitFor(() =>
      expect(rpc.mock.calls.at(-1)?.[1].p_connection_basis).toBe('cultural_work'),
    );
    expect(rpc.mock.calls.at(-1)?.[1].p_field_name).toBe('lgbti_details');
  });
  it('does not offer submission for query, credentials, literal IP, fragments or non-HTTPS URL', async () => {
    rpc.mockResolvedValueOnce({ data: initial, error: null });
    mount();
    select();
    const b = await fill();
    fireEvent.click(screen.getByRole('checkbox'));
    for (const value of [
      'http://music-foundation.org/a',
      'https://x@music-foundation.org/a',
      'https://music-foundation.org/a?x=private',
      'https://music-foundation.org/a#section',
      'https://127.0.0.1/a',
    ]) {
      fireEvent.change(screen.getByLabelText('Public source URL'), {
        target: { value },
      });
      expect(b.disabled).toBe(true);
    }
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('late prior field or dirty-editor response cannot resurrect a receipt form', async () => {
    let complete: (value: unknown) => void = () => {};
    rpc
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      )
      .mockResolvedValueOnce({
        data: { ...initial, snapshot: { ...snapshot, field_name: 'bio', field_value: saved.bio } },
        error: null,
      });
    const view = mount();
    select('description');
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    select('bio');
    await screen.findByText(saved.bio);
    complete({ data: initial, error: null });
    await waitFor(() => expect(screen.queryByText(saved.description)).toBeNull());
    view.rerender(
      <PersonalityManualReceipts
        canManageEvidence={true}
        entityId={saved.id}
        savedRecord={saved}
        dirty={true}
        refresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Submit pending source receipt' })).toBeNull();
    expect(screen.getByText(/Save or discard/)).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it('edits after evidence confirmation require fresh explicit confirmation', async () => {
    rpc.mockResolvedValueOnce({ data: initial, error: null });
    mount();
    select();
    const b = await fill();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(b.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Exact public excerpt'), {
      target: { value: 'A different fictional source excerpt.' },
    });
    expect(b.disabled).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('does not render or read for non-staff, and revocation removes the exact form', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const view = render(
      <PersonalityManualReceipts
        entityId={saved.id}
        savedRecord={saved}
        dirty={false}
        refresh={refresh}
        canManageEvidence={false}
      />,
    );
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: initial, error: null });
    view.rerender(
      <PersonalityManualReceipts
        entityId={saved.id}
        savedRecord={saved}
        dirty={false}
        refresh={refresh}
        canManageEvidence
      />,
    );
    select();
    await screen.findByRole('button', { name: 'Submit pending source receipt' });
    view.rerender(
      <PersonalityManualReceipts
        entityId={saved.id}
        savedRecord={saved}
        dirty={false}
        refresh={refresh}
        canManageEvidence={false}
      />,
    );
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit pending source receipt' })).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('does not confirm a pending readback that differs from the submitted source', async () => {
    rpc
      .mockResolvedValueOnce({ data: initial, error: null })
      .mockResolvedValueOnce({ data: pending, error: null })
      .mockResolvedValueOnce({
        data: {
          ...initial,
          receipts: [
            { ...actualReceipt, source_url: 'https://music-foundation.org/synthetic/other' },
          ],
        },
        error: null,
      });
    mount();
    select();
    const b = await fill();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(b);
    await screen.findByRole('alert');
    expect(screen.queryByText(/Pending source receipt confirmed/)).toBeNull();
    expect(b.disabled).toBe(true);
  });
});
