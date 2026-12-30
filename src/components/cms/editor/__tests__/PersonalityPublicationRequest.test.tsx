/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PersonalityPublicationRequest } from '../PersonalityPublicationRequest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

const FINGERPRINT = 'a'.repeat(64);
const savedRecord = {
  id: 'synthetic-person',
  name: 'Synthetic artist',
  wikidata_qid: 'Q123456',
  wikidata_status: 'resolved',
  visibility: 'private',
  review_status: 'approved',
  verification_status: 'pending',
  description: 'Synthetic description',
  bio: 'Synthetic biography',
  profession: 'Musician',
  lgbti_connection: 'representation',
  lgbti_details: 'Synthetic statement',
  pronouns: null,
  birth_date: null,
};
const eligible = {
  state: 'eligible',
  record: savedRecord,
  fingerprint: FINGERPRINT,
  case_id: null,
};
const mount = (record = savedRecord, dirty = false) => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PersonalityPublicationRequest
        entityId={record.id}
        savedRecord={record}
        dirty={dirty}
        refresh={refresh}
      />
    </QueryClientProvider>,
  );
  return refresh;
};

describe('personality publication review request', () => {
  beforeEach(() => rpc.mockReset());

  it('requires one explicit confirmation, requests only the exact current fingerprint, then shows queued/private', async () => {
    rpc
      .mockResolvedValueOnce({ data: eligible, error: null })
      .mockResolvedValueOnce({ data: { state: 'requested', case_id: null }, error: null })
      .mockResolvedValue({ data: { ...eligible, state: 'already_queued' }, error: null });
    const refresh = mount();
    const button = await screen.findByRole('button', { name: 'Request review for this profile' });
    expect(button).toBeDisabled();
    expect(screen.getByText(/five new requests per rolling 24 hours/)).toBeInTheDocument();
    expect(screen.getByText(/does not verify sources/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('request_personality_publication_review', {
        p_personality_id: savedRecord.id,
        p_expected_fingerprint: FINGERPRINT,
        p_confirmed: true,
      }),
    );
    expect(
      await screen.findByText(/Already in the publication review workflow/),
    ).toBeInTheDocument();
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('does not offer request for unavailable, existing queue or stale saved state', async () => {
    rpc.mockResolvedValueOnce({ data: { state: 'unavailable' }, error: null });
    mount();
    expect(await screen.findByText(/unavailable for this saved record/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Request review for this profile' }),
    ).not.toBeInTheDocument();
  });
  it('does not enable a stale editor snapshot', async () => {
    rpc.mockResolvedValueOnce({
      data: { ...eligible, record: { ...savedRecord, description: 'Changed' } },
      error: null,
    });
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent(/saved profile changed/i);
    expect(
      screen.queryByRole('button', { name: 'Request review for this profile' }),
    ).not.toBeInTheDocument();
  });
  it('does not request eligibility or render the submit button while dirty', () => {
    mount(savedRecord, true);
    expect(screen.getByText(/Save or discard/)).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Request review for this profile' }),
    ).not.toBeInTheDocument();
  });
  it('no private workflow query or action for public records', () => {
    mount({ ...savedRecord, visibility: 'public' });
    expect(rpc).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Request review for this profile' }),
    ).not.toBeInTheDocument();
  });
  it('a rejected request is an error, not publication or queue success', async () => {
    rpc
      .mockResolvedValueOnce({ data: eligible, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'Saved profile changed; reload' } });
    mount();
    const button = await screen.findByRole('button', { name: 'Request review for this profile' });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved profile changed; reload');
    expect(
      screen.queryByText(/Review requested. The profile remains private./),
    ).not.toBeInTheDocument();
  });
});
