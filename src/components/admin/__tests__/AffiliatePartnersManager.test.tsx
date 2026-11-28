/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderWithProviders, screen, fireEvent } from '@/test/test-utils';

const { useAffiliateMock } = vi.hoisted(() => ({ useAffiliateMock: vi.fn() }));

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/hooks/useAffiliateLinks', () => ({ useAffiliateLinks: useAffiliateMock }));
vi.mock('@/hooks/useContentViews', () => ({
  useContentViews: () => ({
    views: [],
    loading: false,
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  }),
}));

import { AffiliatePartnersManager } from '../AffiliatePartnersManager';

beforeEach(() => {
  useAffiliateMock.mockReset();
  useAffiliateMock.mockReturnValue({
    partners: [
      {
        id: 'p1',
        partner_name: 'Booking.com',
        domains: ['booking.com'],
        url_patterns: [],
        parameters: {},
        redirect_template: '',
        enabled: true,
      },
    ],
    loading: false,
    error: null,
    fetchPartners: vi.fn(),
    createPartner: vi.fn(),
    updatePartner: vi.fn(),
    deletePartner: vi.fn(),
  });
});

describe('AffiliatePartnersManager', () => {
  it('renders partner rows', async () => {
    renderWithProviders(<AffiliatePartnersManager />);
    expect(await screen.findByText('Booking.com')).toBeInTheDocument();
  });

  it('opens dialog on Add', () => {
    renderWithProviders(<AffiliatePartnersManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Partner' }));
    expect(screen.getByRole('dialog', { name: 'Add Affiliate Partner' })).toBeInTheDocument();
    expect(screen.getByLabelText('Partner Name *')).toHaveValue('');
  });

  it('keeps routing fields under a collapsed Advanced routing section and a scrollable body', () => {
    renderWithProviders(<AffiliatePartnersManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Partner' }));
    const advanced = screen.getByText('Advanced routing').closest('details')!;
    expect(advanced).not.toHaveAttribute('open');
    expect(advanced).toContainElement(screen.getByLabelText('Go key'));
    expect(advanced).toContainElement(screen.getByLabelText('Redirect Template (optional)'));
    expect(advanced).not.toContainElement(screen.getByLabelText('Partner Name *'));
    expect(screen.getByTestId('partner-dialog-body').className).toMatch(/overflow-y-auto/);
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
  });

  it('opens the partner named by ?partner=<go key> with routing expanded', () => {
    useAffiliateMock.mockReturnValue({
      partners: [
        {
          id: 'p2',
          partner_name: 'GetYourGuide',
          domains: ['getyourguide.com'],
          url_patterns: [],
          parameters: {},
          redirect_template: '',
          enabled: true,
          go_key: 'getyourguide',
        },
      ],
      loading: false,
      error: null,
      fetchPartners: vi.fn(),
      createPartner: vi.fn(),
      updatePartner: vi.fn(),
      deletePartner: vi.fn(),
    });
    renderWithProviders(<AffiliatePartnersManager />, {
      route: '/x?tab=partners&partner=getyourguide',
    });
    expect(screen.getByRole('dialog', { name: 'Edit Partner' })).toBeInTheDocument();
    expect(screen.getByLabelText('Go key')).toHaveValue('getyourguide');
    expect(screen.getByText('Advanced routing').closest('details')).toHaveAttribute('open');
  });
});
