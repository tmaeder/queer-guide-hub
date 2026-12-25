import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimOutreachPanel } from '../ClaimOutreachPanel';
import type { OutreachBatch, OutreachCandidate, OutreachState } from '@/hooks/useClaimOutreach';

const state = vi.hoisted(() => ({
  candidates: [] as OutreachCandidate[],
  filters: [] as unknown[],
  outreach: null as OutreachState | null,
  send: vi.fn(),
  resume: vi.fn(),
  resumeError: null as Error | null,
  preview: vi.fn(),
  previewReset: vi.fn(),
  batches: [] as OutreachBatch[],
  previewData: null as { subject: string; text: string; html: string } | null,
  sendData: null as { sent: number; skipped: number; trimmed: number } | null,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, fallback?: unknown, opts?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key;
      return opts ? text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(opts[k] ?? '')) : text;
    },
  }),
}));
vi.mock('@/hooks/useClaimOutreach', () => ({
  OUTREACH_PAGE_SIZE: 50,
  useClaimOutreachState: () => ({ data: state.outreach, error: null }),
  useClaimOutreachCandidates: (filters: unknown) => {
    state.filters.push(filters);
    return { data: state.candidates, isPending: false, error: null };
  },
  useClaimOutreachBatches: () => ({ data: state.batches, error: null }),
  useClaimOutreachSend: () => ({
    mutate: state.send,
    isPending: false,
    data: state.sendData,
    error: null,
  }),
  useClaimOutreachResume: () => ({
    mutate: state.resume,
    isPending: false,
    error: state.resumeError,
  }),
  useClaimOutreachPreview: () => ({
    mutate: state.preview,
    reset: state.previewReset,
    isPending: false,
    data: state.previewData,
    error: null,
  }),
}));

const candidate = (n: number): OutreachCandidate => ({
  entity_type: 'venues',
  entity_id: `10000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
  name: `Venue ${n}`,
  slug: `venue-${n}`,
  city: 'Berlin',
  country_code: 'DE',
  email_masked: `v***@example${n}.org`,
  trust: n % 2 ? 'auto' : 'review',
  tier: n === 1 ? 'high' : 'normal',
  quality: n === 1 ? 92 : null,
});
const renderPanel = () =>
  render(
    <MemoryRouter>
      <ClaimOutreachPanel />
    </MemoryRouter>,
  );

beforeEach(() => {
  state.candidates = [candidate(1), candidate(2)];
  state.outreach = {
    sent_24h: 3,
    cap: 50,
    remaining: 47,
    paused: false,
    pause_reason: null,
    complaints: 0,
    bounces: 0,
    window: 3,
    pool_refreshed_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    pool_rows: 2,
    high_rows: 805,
  };
  state.filters = [];
  state.send.mockReset();
  state.resume.mockReset();
  state.resumeError = null;
  state.preview.mockReset();
  state.previewReset.mockReset();
  state.batches = [];
  state.previewData = null;
  state.sendData = null;
});

describe('ClaimOutreachPanel', () => {
  it('renders candidates with public links, masked email and trust', () => {
    renderPanel();
    expect(screen.getByText('Sent in the last 24 hours: 3 of 50')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Venue 1' })).toHaveAttribute(
      'href',
      '/venues/venue-1',
    );
    expect(screen.getByText('v***@example1.org')).toBeInTheDocument();
    expect(screen.getByText('Instant')).toBeInTheDocument();
    expect(screen.getByText('Review')).toBeInTheDocument();
  });

  it('starts on high-quality listings and shows how many are left', () => {
    renderPanel();
    expect(state.filters.at(-1)).toMatchObject({ tier: 'high' });
    expect(screen.getByText('High-quality listings left: 805')).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /Venue 1/ });
    expect(within(row).getByText('High quality')).toBeInTheDocument();
    expect(within(row).getByText('92')).toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: /Venue 2/ })).queryByText('High quality'),
    ).toBeNull();
  });

  it('says when the candidate list was built', () => {
    renderPanel();
    expect(screen.getByText(/Candidate list updated 3 hours ago\./)).toBeInTheDocument();
    expect(screen.getByText(/updates every 6 hours/)).toBeInTheDocument();
  });

  it('explains an empty list while the candidate list is still being built', () => {
    state.candidates = [];
    state.outreach = { ...state.outreach!, pool_refreshed_at: null, pool_rows: 0 };
    renderPanel();
    expect(
      screen.getByText('The candidate list is being built. It is ready within 6 hours.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('No listings to contact.')).toBeNull();
    expect(screen.queryByText(/Candidate list updated/)).toBeNull();
  });

  it('caps select-all at 50', async () => {
    state.candidates = Array.from({ length: 60 }, (_, i) => candidate(i + 1));
    state.outreach = { ...state.outreach!, sent_24h: 0, remaining: 50 };
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Select all on page' }));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(50);
    expect(screen.getByRole('button', { name: 'Send to 50 listings' })).toBeEnabled();
  });

  it('sends only after confirmation, with type and id items', async () => {
    renderPanel();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Venue 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send to 1 listings' }));
    expect(state.send).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Each listing gets one email, ever.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(state.send).toHaveBeenCalledWith(
      [{ type: 'venues', id: candidate(2).entity_id }],
      expect.anything(),
    );
  });

  it('shows the send result with the daily-limit hold-back', () => {
    state.sendData = { sent: 4, skipped: 3, trimmed: 2 };
    renderPanel();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sent 4. 1 not eligible. 2 held back by the daily limit.',
    );
  });

  it('keeps an empty status region before anything is sent', () => {
    renderPanel();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('limits select-all to what is left of the daily cap', async () => {
    state.candidates = Array.from({ length: 20 }, (_, i) => candidate(i + 1));
    state.outreach = { ...state.outreach!, sent_24h: 45, remaining: 5 };
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Select all on page' }));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(5);
    expect(screen.getByRole('checkbox', { name: 'Select Venue 6' })).toBeDisabled();
  });

  it('blocks selection and sending once the daily limit is reached', () => {
    state.outreach = { ...state.outreach!, sent_24h: 50, remaining: 0 };
    renderPanel();
    expect(screen.getByText(/daily limit is reached/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Venue 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Select all on page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send to 0 listings' })).toBeDisabled();
  });

  it('disables sending while paused', async () => {
    state.outreach = { ...state.outreach!, paused: true, pause_reason: 'Spam complaint.' };
    renderPanel();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Venue 1' }));
    expect(screen.getByRole('button', { name: 'Send to 1 listings' })).toBeDisabled();
  });

  it('clears the selection and the preview on page change', async () => {
    state.candidates = Array.from({ length: 50 }, (_, i) => candidate(i + 1));
    renderPanel();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Venue 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
    expect(state.previewReset).toHaveBeenCalled();
  });

  it('drops selected rows that leave the candidate list', async () => {
    const { rerender } = renderPanel();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Venue 1' }));
    state.candidates = [candidate(2)];
    rerender(
      <MemoryRouter>
        <ClaimOutreachPanel />
      </MemoryRouter>,
    );
    state.candidates = [candidate(1), candidate(2)];
    rerender(
      <MemoryRouter>
        <ClaimOutreachPanel />
      </MemoryRouter>,
    );
    expect(screen.getByRole('checkbox', { name: 'Select Venue 1' })).not.toBeChecked();
  });

  it('shows complaints in the batch history', () => {
    state.batches = [
      {
        id: 'b1',
        created_at: '2026-12-13T10:00:00Z',
        origin: 'admin',
        created_by: 'admin',
        requested_count: 5,
        sent_count: 5,
        claimed: 1,
        declined: 1,
        bounced: 0,
        complained: 2,
        pending: 1,
      },
    ];
    renderPanel();
    expect(screen.getByRole('columnheader', { name: 'Complaints' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '2' })).toBeInTheDocument();
  });

  it('shows a paused banner and resumes after confirmation', async () => {
    state.outreach = {
      ...state.outreach!,
      paused: true,
      pause_reason: 'A recipient marked an outreach email as spam.',
    };
    state.resumeError = new Error('Admin required');
    const { rerender } = renderPanel();
    // one alert for the banner, one for the error, never one inside the other
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);
    for (const alert of alerts) expect(within(alert).queryAllByRole('alert')).toHaveLength(0);
    state.resumeError = null;
    rerender(
      <MemoryRouter>
        <ClaimOutreachPanel />
      </MemoryRouter>,
    );
    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent('A recipient marked an outreach email as spam.');
    await userEvent.click(within(banner).getByRole('button', { name: 'Resume sending' }));
    expect(state.resume).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Resume' }),
    );
    expect(state.resume).toHaveBeenCalled();
  });

  it('previews the first selected listing and shows its subject', async () => {
    state.previewData = { subject: 'Your listing on queer.guide: Venue 1', text: 'Body', html: '' };
    renderPanel();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Venue 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Preview email' }));
    expect(state.preview).toHaveBeenCalledWith({ type: 'venues', id: candidate(1).entity_id });
    expect(screen.getByText('Your listing on queer.guide: Venue 1')).toBeInTheDocument();
  });
});
