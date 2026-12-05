import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';

/**
 * Attribution on /tags/interactions.
 *
 * WHY THIS IS A UNIT TEST AND NOT AN E2E. The e2e for this page runs against
 * PRODUCTION, so it can only ever assert what prod currently serves. The most
 * important case here is the one prod must never be in — an RPC response with
 * no `sources` — and the only way to exercise that deliberately is to hand the
 * component the payload directly.
 *
 * THE REGRESSION BEING GUARDED. `substance_interaction_matrix()` used to return
 * `source: 'tripsit'` as a literal over a grid where 55 of 476 rows are
 * eve&rave Substanzhandbuch or FDA labels. The page fell back to that scalar
 * when `sources` was absent. `20261207100000` deleted the scalar and this file
 * pins the consequence: absence must render SILENCE, never a guessed name.
 */

const mockMatrix = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn(async () => ({ data: await mockMatrix(), error: null })) },
}));

const { default: SubstanceInteractionsPage } = await import('../SubstanceInteractionsPage');

const MDMA = '11111111-1111-1111-1111-111111111111';
const MAOIS = '22222222-2222-2222-2222-222222222222';

const matrix = (over: Record<string, unknown> = {}) => ({
  axis: [
    { id: MDMA, slug: 'mdma', name: 'MDMA' },
    { id: MAOIS, slug: 'maois', name: 'MAOIs' },
  ],
  cells: [
    {
      a: MDMA < MAOIS ? MDMA : MAOIS,
      b: MDMA < MAOIS ? MAOIS : MDMA,
      status: 'dangerous',
      severity: 1,
      note: 'Serotonin syndrome risk.',
      source: 'eve&rave Substanzhandbuch',
      source_url: 'https://www.eve-rave.ch/das-substanzhandbuch/',
    },
  ],
  sources: [
    { source: 'tripsit', source_url: 'https://combo.tripsit.me/', cells: 421 },
    {
      source: 'eve&rave Substanzhandbuch',
      source_url: 'https://www.eve-rave.ch/das-substanzhandbuch/',
      cells: 48,
    },
    { source: 'FDA label', source_url: 'https://dailymed.nlm.nih.gov/x', cells: 7 },
  ],
  ...over,
});

describe('/tags/interactions attribution', () => {
  beforeEach(() => {
    mockMatrix.mockReset();
  });

  it('offers a working Health link until the chart target exists', async () => {
    let resolveMatrix!: (value: ReturnType<typeof matrix>) => void;
    mockMatrix.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMatrix = resolve;
        }),
    );
    renderWithProviders(<SubstanceInteractionsPage />, { route: '/tags/interactions' });
    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Drug interaction chart',
    });
    const intro = heading.closest('.knowledge-section-intro') as HTMLElement;
    expect(within(intro).getByRole('link', { name: 'Health', exact: true })).toHaveAttribute(
      'href',
      '/tags/health',
    );
    expect(intro.querySelector('a[href*="#"]')).toBeNull();
    resolveMatrix(matrix());
    expect(await within(intro).findByRole('link', { name: 'Check a combination' })).toHaveAttribute(
      'href',
      '/tags/interactions#checker-h',
    );
    expect(document.getElementById('checker-h')).not.toBeNull();
  });

  it('credits every source in the grid, not just the largest', async () => {
    mockMatrix.mockReturnValue(matrix());
    renderWithProviders(<SubstanceInteractionsPage />);

    const credit = await screen.findByTestId('interaction-credit');
    // The property, not a fixed string: every source the payload declares is
    // named. Asserting only "TripSit" would have passed against the bug.
    for (const name of ['TripSit', 'eve&rave Substanzhandbuch', 'FDA label']) {
      expect(credit).toHaveTextContent(name);
    }
  });

  it('renders NO credit when the response declares no sources', async () => {
    // The pre-migration RPC shape. The page used to fall back to a top-level
    // `source` scalar here, which always said 'tripsit' — reinstating the exact
    // misattribution. Silence is the correct answer; a wrong name is not.
    mockMatrix.mockReturnValue({ ...matrix(), sources: undefined });
    renderWithProviders(<SubstanceInteractionsPage />);

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByTestId('interaction-credit')).not.toBeInTheDocument();
    expect(screen.queryByText(/TripSit/)).not.toBeInTheDocument();
  });

  it('names the source of the specific pair the checker answers', async () => {
    // The footer says which bodies contributed somewhere. This box gives ONE
    // verdict, and the reader acting on it is entitled to know whose it is —
    // here a pair that is NOT TripSit's, so a page-level assumption would show
    // the wrong attributor.
    mockMatrix.mockReturnValue(matrix());
    // Picks travel in the URL, so a shared link opens on the same answer.
    renderWithProviders(<SubstanceInteractionsPage />, {
      route: '/tags/interactions?with=mdma,maois',
    });

    const box = await screen.findByTestId('pair-verdict');
    expect(box).toHaveTextContent(/MDMA \+ MAOIs|MAOIs \+ MDMA/);
    // Scoped to the verdict box on purpose: the footer credit names all three
    // sources, so an unscoped query would pass even if this box said nothing.
    expect(box).toHaveTextContent('eve&rave Substanzhandbuch');
    expect(box).not.toHaveTextContent('TripSit');
  });
});

describe('/tags/interactions lookup', () => {
  beforeEach(() => {
    mockMatrix.mockReset();
  });

  it('lists everything one substance is rated against, and says what is unrated', async () => {
    mockMatrix.mockReturnValue(matrix());
    renderWithProviders(<SubstanceInteractionsPage />, { route: '/tags/interactions?with=mdma' });
    const list = await screen.findByTestId('substance-ratings');
    expect(list).toHaveTextContent('MAOIs');
    expect(list).toHaveTextContent('Serotonin syndrome risk.');
  });

  it('warns that GHB is dangerous on its own, whatever it is paired with', async () => {
    const GHB = '33333333-3333-3333-3333-333333333333';
    mockMatrix.mockReturnValue(
      matrix({ axis: [...matrix().axis, { id: GHB, slug: 'ghb', name: 'GHB' }] }),
    );
    renderWithProviders(<SubstanceInteractionsPage />, { route: '/tags/interactions?with=ghb' });
    const note = await screen.findByTestId('standalone-warning');
    expect(note).toHaveTextContent(/dangerous on its own/);
    expect(note).toHaveTextContent(/overdose/);
    expect(note).toHaveTextContent('FRANK');
  });

  it('opens a panel with the reason when a chart cell is clicked', async () => {
    mockMatrix.mockReturnValue(matrix({ sources: undefined }));
    renderWithProviders(<SubstanceInteractionsPage />, { route: '/tags/interactions' });
    // The toggle hides rows with under 5 ratings; this fixture has one each.
    fireEvent.click(await screen.findByRole('switch'));
    const cells = await screen.findAllByTitle(/Serotonin syndrome risk\./);
    fireEvent.click(cells[0]);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Serotonin syndrome risk.');
    expect(dialog).toHaveTextContent('eve&rave Substanzhandbuch');
  });

  it("opens the standalone warning when the chart's warning mark is clicked", async () => {
    const GHB = '33333333-3333-3333-3333-333333333333';
    const base = matrix({ sources: undefined });
    mockMatrix.mockReturnValue({
      ...base,
      axis: [...base.axis, { id: GHB, slug: 'ghb', name: 'GHB' }],
      cells: [
        ...base.cells,
        {
          a: MDMA,
          b: GHB,
          status: 'caution',
          severity: 3,
          note: null,
          source: 'tripsit',
          source_url: null,
        },
      ],
    });
    renderWithProviders(<SubstanceInteractionsPage />, { route: '/tags/interactions' });
    fireEvent.click(await screen.findByRole('switch'));
    const marks = await screen.findAllByRole('button', { name: /dangerous on its own/ });
    fireEvent.click(marks[0]);
    const note = await screen.findByTestId('standalone-warning');
    expect(note).toHaveTextContent(/overdose/);
  });

  it('offers common pairs before anything is picked, and one tap answers it', async () => {
    const GHB = '33333333-3333-3333-3333-333333333333';
    const ALC = '44444444-4444-4444-4444-444444444444';
    const base = matrix({ sources: undefined });
    mockMatrix.mockReturnValue({
      ...base,
      axis: [
        ...base.axis,
        { id: GHB, slug: 'ghb', name: 'GHB' },
        { id: ALC, slug: 'alcohol', name: 'Alcohol' },
      ],
      cells: [
        ...base.cells,
        {
          a: GHB,
          b: ALC,
          status: 'dangerous',
          severity: 1,
          note: 'Breathing stops.',
          source: 'tripsit',
          source_url: null,
        },
      ],
    });
    renderWithProviders(<SubstanceInteractionsPage />, { route: '/tags/interactions' });
    fireEvent.click(await screen.findByRole('button', { name: 'GHB + Alcohol' }));
    expect(await screen.findByTestId('pair-verdict')).toHaveTextContent('Breathing stops.');
    // A pair whose substances are not on the chart is not offered.
    expect(screen.queryByRole('button', { name: /Poppers/ })).toBeNull();
  });

  it('keeps the brand the reader picked in the pair heading', async () => {
    const POP = '55555555-5555-5555-5555-555555555555';
    const SIL = '66666666-6666-6666-6666-666666666666';
    const VIA = '77777777-7777-7777-7777-777777777777';
    const base = matrix({ sources: undefined });
    mockMatrix.mockReturnValue({
      ...base,
      axis: [
        ...base.axis,
        { id: POP, slug: 'poppers', name: 'Poppers' },
        { id: SIL, slug: 'sildenafil', name: 'Sildenafil' },
        { id: VIA, slug: 'viagra', name: 'Viagra' },
      ],
      cells: [
        ...base.cells,
        {
          a: POP,
          b: SIL,
          status: 'dangerous',
          severity: 1,
          note: 'Blood pressure crash.',
          source: 'tripsit',
          source_url: null,
        },
      ],
    });
    renderWithProviders(<SubstanceInteractionsPage />, {
      route: '/tags/interactions?with=poppers,viagra',
    });
    expect(await screen.findByTestId('pair-verdict')).toHaveTextContent(/Poppers \+ Viagra/);
  });
});
