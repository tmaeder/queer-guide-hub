import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '@/i18n/locales/en.json';
import de from '@/i18n/locales/de.json';
import { describeRejection } from '@/lib/submissionRejectionReasons';

const submissions = [
  {
    id: 'a',
    content_type: 'event',
    status: 'rejected',
    submitted_at: '2026-12-10',
    name: 'Auto rejected',
    promoted: false,
    promoted_to_id: null,
    promoted_to_table: null,
    reviewer_notes: null,
  },
  {
    id: 'b',
    content_type: 'event',
    status: 'rejected',
    submitted_at: '2026-12-10',
    name: 'Human rejected',
    promoted: false,
    promoted_to_id: null,
    promoted_to_table: null,
    reviewer_notes: 'Already listed.',
  },
  {
    id: 'c',
    content_type: 'event',
    status: 'approved',
    submitted_at: '2026-12-10',
    name: 'Live',
    promoted: true,
    promoted_to_id: 'ev1',
    promoted_to_table: 'events',
    reviewer_notes: null,
  },
  {
    id: 'd',
    content_type: 'venue',
    status: 'rejected',
    submitted_at: '2026-12-10',
    name: 'Rejected without reason',
    promoted: false,
    promoted_to_id: null,
    promoted_to_table: null,
    reviewer_notes: null,
  },
  {
    id: 'e',
    content_type: 'venue',
    status: 'duplicate',
    submitted_at: '2026-12-10',
    name: 'Duplicate without reason',
    promoted: false,
    promoted_to_id: null,
    promoted_to_table: null,
    reviewer_notes: null,
  },
];

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useUserSubmissions', () => ({
  useUserSubmissions: () => ({ data: submissions, isLoading: false }),
}));
vi.mock('@/hooks/useSubmissionRejectionReasons', () => ({
  useSubmissionRejectionReasons: () => ({
    data: {
      a: [{ code: 'E_NO_LOCATION', title: 'No location of any kind' }],
      b: [{ code: 'E_NO_LOCATION', title: 'No location of any kind' }],
      c: [{ code: 'E_NO_LOCATION', title: 'No location of any kind' }],
    },
  }),
}));

vi.mock('@/hooks/usePublishedSubmissionLinks', () => ({
  usePublishedSubmissionLinks: () => ({ data: { ev1: '/events/live-party' } }),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({
    to,
    children,
    ...rest
  }: { to: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { UserSubmissionsList } from '../UserSubmissionsList';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: en }, de: { translation: de } },
    interpolation: { escapeValue: false },
  });
});
afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

const renderList = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <UserSubmissionsList />
    </I18nextProvider>,
  );

describe('UserSubmissionsList rejection reasons', () => {
  it('shows the failed check when no reviewer note exists', () => {
    renderList();
    expect(screen.getByText('Not published:')).toBeInTheDocument();
    expect(screen.getAllByText(/No location was given/)).toHaveLength(1);
  });

  it('links a published submission to its live page and leaves the rest unlinked', () => {
    renderList();
    const link = screen.getByRole('link', { name: 'Live (opens in a new tab)' });
    expect(link).toHaveAttribute('href', '/events/live-party');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: 'Auto rejected' })).toBeNull();
  });

  it('prefers the reviewer note over the automatic check', () => {
    renderList();
    expect(screen.getByText('Already listed.')).toBeInTheDocument();
  });

  it('says plainly that a rejection was not published when there is no note or check', () => {
    renderList();
    // Only the rejected row without a note or check gets the fallback; the
    // duplicate row's badge already says why.
    expect(screen.getAllByText("This wasn't published after review.")).toHaveLength(1);
  });

  it('shows the fallback line in German', async () => {
    await i18n.changeLanguage('de');
    renderList();
    expect(screen.getByText('Wurde nach der Prüfung nicht veröffentlicht.')).toBeInTheDocument();
  });

  it('renders the reason, status and type in German', async () => {
    await i18n.changeLanguage('de');
    renderList();
    expect(screen.getByText('Nicht veröffentlicht:')).toBeInTheDocument();
    expect(screen.getByText(/Es wurde kein Ort angegeben/)).toBeInTheDocument();
    expect(screen.getAllByText('abgelehnt')).toHaveLength(3);
    expect(screen.getByText('veröffentlicht')).toBeInTheDocument();
    expect(screen.getAllByText(/Veranstaltung/).length).toBeGreaterThan(0);
  });
});

describe('describeRejection', () => {
  it('tells a type mismatch how to fix it in German', async () => {
    await i18n.changeLanguage('de');
    expect(
      describeRejection([{ code: 'E_ENTITY_TYPE_MISMATCH', title: 'x' }], i18n.t, 'de'),
    ).toEqual([
      'Das passt nicht zu dem Typ, den du gewählt hast. Eine Veranstaltung braucht ein Datum, ein Veranstaltungsort ist ein Ort ohne Datum. Wähle den richtigen Typ und reiche es erneut ein.',
    ]);
  });

  it('states the title minimum in English and German', async () => {
    const short = [{ code: 'E_TITLE_TOO_SHORT', title: 'x' }];
    expect(describeRejection(short, i18n.t, 'en')).toEqual([
      'The title is too short: it needs at least 3 characters.',
    ]);
    await i18n.changeLanguage('de');
    expect(describeRejection(short, i18n.t, 'de')).toEqual([
      'Der Titel ist zu kurz: Er braucht mindestens 3 Zeichen.',
    ]);
  });

  const rows = [
    { code: 'E_MISSING_START_DATE', title: 'x' },
    { code: 'E_UNKNOWN', title: 'Some registry title' },
    { code: 'E_NOTHING', title: null },
    { code: 'E_MISSING_START_DATE', title: 'x' },
  ];

  it('uses the registry title for an unlisted code only in English', async () => {
    expect(describeRejection(rows, i18n.t, 'en')).toEqual([
      'No start date was given.',
      'Some registry title.',
      'It failed an automatic check.',
    ]);
    await i18n.changeLanguage('de');
    expect(describeRejection(rows, i18n.t, 'de')).toEqual([
      'Es wurde kein Startdatum angegeben.',
      'Es hat eine automatische Prüfung nicht bestanden.',
    ]);
  });

  it('explains every event date code in German instead of the generic line', async () => {
    await i18n.changeLanguage('de');
    const dateRows = [
      { code: 'E_INVALID_START_DATE', title: 'x' },
      { code: 'E_INVALID_END_DATE', title: 'x' },
      { code: 'E_END_BEFORE_START', title: 'x' },
    ];
    expect(describeRejection(dateRows, i18n.t, 'de')).toEqual([
      'Das Startdatum konnte nicht gelesen werden.',
      'Das Enddatum konnte nicht gelesen werden.',
      'Das Enddatum liegt vor dem Startdatum.',
    ]);
  });
});
