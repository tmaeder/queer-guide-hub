import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminMarketing from '../AdminMarketing';
import type { FlyerCampaign } from '@/lib/redirects/flyer';

const mocks = vi.hoisted(() => ({
  campaigns: {} as Record<string, unknown>,
  report: {} as Record<string, unknown>,
  flyerProps: [] as unknown[],
}));
vi.mock('@/hooks/useFlyerCampaigns', () => ({
  useFlyerCampaigns: () => mocks.campaigns,
  useFlyerScanReport: () => mocks.report,
}));
vi.mock('@/hooks/usePrivateMarketingFiles', () => ({
  usePrivateMarketingFiles: (previews: string[], sheets: string[]) => ({
    isError: false,
    data: Object.fromEntries(
      [...previews, ...sheets].map((p) => [p, `https://signed.example/${p}?token=t`]),
    ),
  }),
}));
vi.mock('@/components/admin/redirects/RedirectFlyerBuilder', () => ({
  RedirectFlyerBuilder: (props: { reprint?: { shortUrl: string } }) => {
    mocks.flyerProps.push(props);
    return (
      <div role="dialog" aria-label="Flyer builder">
        {props.reprint?.shortUrl ?? 'new'}
      </div>
    );
  },
}));
vi.mock('@/components/admin/redirects/ReferenceStickerBuilder', () => ({
  ReferenceStickerBuilder: (props: { collection: string }) => (
    <div role="dialog" aria-label="Sticker builder">
      {props.collection}
    </div>
  ),
}));
vi.mock('@/components/admin/redirects/RedirectLinkBuilder', () => ({
  RedirectLinkBuilder: () => <div role="dialog" aria-label="Link builder" />,
}));

const campaign = (over: Partial<FlyerCampaign> = {}): FlyerCampaign => ({
  id: 'r1',
  slug: 'flyer-events-zurich',
  shortUrl: 'https://queer.guide/go/flyer-events-zurich',
  design: 'events',
  kind: 'flyer-a6',
  lang: 'de',
  city: 'Zurich',
  spot: '',
  scans: 12,
  createdAt: '2026-12-11T20:00:00Z',
  enabled: true,
  ...over,
});

function show() {
  return render(
    <MemoryRouter initialEntries={['/admin/marketing']}>
      <AdminMarketing />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.flyerProps = [];
  mocks.campaigns = {
    isPending: false,
    isError: false,
    data: [
      campaign(),
      campaign({
        id: 'r2',
        slug: 'flyer-help-berlin-en',
        shortUrl: 'https://queer.guide/go/flyer-help-berlin-en',
        city: 'Berlin',
        design: 'help',
        lang: 'en',
        scans: 3,
      }),
    ],
  };
  mocks.report = {
    isPending: false,
    isError: false,
    data: {
      totals: { clicks: 9 },
      breakdowns: {
        city: [
          { label: 'Zürich', count: 6 },
          { label: '', count: 2 },
          { label: 'Berlin', count: 1 },
        ],
      },
    },
  };
});

describe('AdminMarketing hub', () => {
  it('opens the flyer and link builders right on the hub', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Print templates' }));
    expect(screen.getByRole('dialog', { name: 'Flyer builder' })).toHaveTextContent('new');
    fireEvent.click(screen.getByRole('button', { name: 'New tracked link' }));
    expect(screen.getByRole('dialog', { name: 'Link builder' })).toBeInTheDocument();
  });

  it('opens branded flag and hanky sticker catalogs', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Flag stickers' }));
    expect(screen.getByRole('dialog', { name: 'Sticker builder' })).toHaveTextContent('flags');
    fireEvent.click(screen.getByRole('button', { name: 'Hanky code stickers' }));
    expect(screen.getByRole('dialog', { name: 'Sticker builder' })).toHaveTextContent('hanky');
  });

  it('opens format-specific templates directly', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Square sticker' }));
    expect(mocks.flyerProps.at(-1)).toMatchObject({ initialKind: 'sticker-square' });
  });

  it('lists every flyer campaign with where it was handed out and its scans', () => {
    show();
    const section = screen.getByRole('heading', { name: 'Print campaigns' }).closest('section')!;
    const rows = within(section).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Zurich.*Events · Flyer A6 · Deutsch.*12.*scans/);
    expect(
      screen.getByText(/2 links in 2 cities · 9 QR scans in the last 30 days/),
    ).toBeInTheDocument();
  });

  it('reprints an existing flyer from its own link instead of creating a new one', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Reprint the Help flyer a6 for Berlin' }));
    expect(screen.getByRole('dialog', { name: 'Flyer builder' })).toHaveTextContent(
      'https://queer.guide/go/flyer-help-berlin-en',
    );
    expect(mocks.flyerProps.at(-1)).toMatchObject({
      reprint: { design: 'help', kind: 'flyer-a6', lang: 'en' },
    });
  });

  it('ranks scanner cities and skips the unknown bucket', () => {
    show();
    const ranked = within(screen.getByRole('heading', { name: 'Where people scan' }).parentElement!)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(ranked).toEqual(['Zürich6', 'Berlin1']);
  });

  it('shows a purposeful empty state with the primary action', () => {
    mocks.campaigns = { isPending: false, isError: false, data: [] };
    show();
    expect(screen.getByText('No print campaigns yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print your first template' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Where people scan' })).toBeNull();
  });

  it('reports a load failure with a retry instead of an empty list', () => {
    const refetch = vi.fn();
    mocks.campaigns = { isPending: false, isError: true, error: new Error('boom'), refetch };
    show();
    expect(screen.getByRole('alert')).toHaveTextContent('Print campaigns could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('offers the print-ready print-ready sticker files, and every file ships', () => {
    show();
    const section = screen.getByRole('region', { name: 'Print-ready files' });
    const files = [
      ...within(section)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')!),
      ...within(section)
        .getAllByRole('img')
        .map((img) => img.getAttribute('src')!),
    ];
    expect(files).toHaveLength(30);
    for (const set of [
      'pride-flags',
      'queer-symbols',
      'gender-symbols',
      'scene-icons',
      'kink-symbols',
      'kink-symbols-2',
      'kink-symbols-3',
      'slogan-stickers',
      'slogan-stickers-2',
    ])
      expect(files).toContain(`/downloads/${set}/${set}-sheet.pdf`);
    // 18+ sheets: signed URLs from the private bucket, never a public file
    for (const set of ['slogan-stickers-18', 'slogan-stickers-18-2', 'slogan-stickers-18-3']) {
      expect(files).toContain(`https://signed.example/${set}/${set}-sheet.pdf?token=t`);
      expect(files).toContain(`https://signed.example/${set}/${set}-preview.webp?token=t`);
      expect(existsSync(resolve(__dirname, '../../../../public/downloads', set))).toBe(false);
    }
    for (const side of ['left', 'right'])
      for (const sheet of [1, 2])
        expect(files).toContain(`/downloads/hanky-codes/hanky-codes-${side}-sheet-${sheet}.pdf`);
    for (const file of files.filter((f) => f.startsWith('/')))
      expect(existsSync(resolve(__dirname, '../../../../public', file.slice(1)))).toBe(true);
  });

  it('keeps the remaining tools one click away', () => {
    show();
    const nav = screen.getByRole('navigation', { name: 'More tools' });
    const hrefs = within(nav)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      '/admin/content/redirects',
      '/admin/email',
      '/admin/affiliate',
      '/admin/design?tab=seo',
      '/admin/analytics',
    ]);
  });
});
