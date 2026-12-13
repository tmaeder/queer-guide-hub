import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimOutreachPanel } from '../ClaimOutreachPanel';
import type { OutreachCandidate, OutreachState } from '@/hooks/useClaimOutreach';

const state = vi.hoisted(() => ({
  candidates: [] as OutreachCandidate[],
  outreach: null as OutreachState | null,
  send: vi.fn(),
  resume: vi.fn(),
  preview: vi.fn(),
  previewData: null as { subject: string; text: string; html: string } | null,
  sendData: null as { sent: number; skipped: number } | null,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: unknown, opts?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key;
      return opts ? text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(opts[k] ?? '')) : text;
    },
  }),
}));
vi.mock('@/hooks/useClaimOutreach', () => ({
  OUTREACH_PAGE_SIZE: 50,
  useClaimOutreachState: () => ({ data: state.outreach, error: null }),
  useClaimOutreachCandidates: () => ({ data: state.candidates, isPending: false, error: null }),
  useClaimOutreachBatches: () => ({ data: [], error: null }),
  useClaimOutreachSend: () => ({
    mutate: state.send,
    isPending: false,
    data: state.sendData,
    error: null,
  }),
  useClaimOutreachResume: () => ({ mutate: state.resume, isPending: false, error: null }),
  useClaimOutreachPreview: () => ({
    mutate: state.preview,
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
  };
  state.send.mockReset();
  state.resume.mockReset();
  state.preview.mockReset();
  state.previewData = null;
  state.sendData = null;
});

describe('ClaimOutreachPanel', () => {
  it('renders candidates with public links, masked email and trust', () => {
    renderPanel();
    expect(screen.getByText('Sent today: 3 of 50')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Venue 1' })).toHaveAttribute(
      'href',
      '/venues/venue-1',
    );
    expect(screen.getByText('v***@example1.org')).toBeInTheDocument();
    expect(screen.getByText('Instant')).toBeInTheDocument();
    expect(screen.getByText('Review')).toBeInTheDocument();
  });

  it('caps select-all at 50', async () => {
    state.candidates = Array.from({ length: 60 }, (_, i) => candidate(i + 1));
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

  it('shows the send result', () => {
    state.sendData = { sent: 4, skipped: 1 };
    renderPanel();
    expect(screen.getByRole('status')).toHaveTextContent('Sent 4, skipped 1.');
  });

  it('shows a paused banner and resumes after confirmation', async () => {
    state.outreach = {
      ...state.outreach!,
      paused: true,
      pause_reason: 'A recipient marked an outreach email as spam.',
    };
    renderPanel();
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
