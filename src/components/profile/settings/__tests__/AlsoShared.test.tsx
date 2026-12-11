import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: string | Record<string, unknown>) =>
      typeof o === 'string' ? o : typeof o?.defaultValue === 'string' ? o.defaultValue : key,
  }),
}));

const q = vi.hoisted(() => ({
  body: undefined as unknown,
  page: undefined as unknown,
  intimate: { isSuccess: false, data: undefined as unknown },
  dating: undefined as unknown,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useBodyProfile', () => ({ useBodyProfile: () => ({ data: q.body }) }));
vi.mock('@/hooks/useProfilePage', () => ({ useProfilePage: () => ({ data: q.page }) }));
vi.mock('@/hooks/useIntimateProfile', () => ({ useMyIntimateProfile: () => q.intimate }));
vi.mock('@/hooks/useDatingMatching', () => ({
  useDatingMatchingSettings: () => ({ data: q.dating }),
}));

const { AlsoShared } = await import('../AlsoShared');

const renderIt = () =>
  render(
    <MemoryRouter>
      <AlsoShared />
    </MemoryRouter>,
  );
const row = (id: string) => screen.getByTestId(`also-shared-${id}`);

describe('AlsoShared', () => {
  beforeEach(() => {
    q.body = undefined;
    q.page = undefined;
    q.intimate = { isSuccess: false, data: undefined };
    q.dating = undefined;
  });

  it('says nothing until something has loaded', () => {
    const { container } = renderIt();
    expect(container).toBeEmptyDOMElement();
  });

  it('states what each item shares and links to where it is set', () => {
    q.body = { visibility: 'members' };
    q.page = { public_page: true };
    q.intimate = { isSuccess: true, data: { opted_in_at: '2026-01-01' } };
    q.dating = { dating_enabled: false };
    renderIt();
    expect(row('body')).toHaveTextContent('Members');
    expect(within(row('body')).getByRole('link')).toHaveAttribute('href', '/settings/body');
    expect(row('link-page')).toHaveTextContent('Anyone with the link');
    expect(row('intimate')).toHaveTextContent('Opted-in 18+ members');
    expect(row('dating')).toHaveTextContent('Hidden');
    expect(within(row('dating')).getByRole('link')).toHaveAttribute('href', '/settings/dating');
  });

  it('reads no body row and no link page as private, and no intimate row as not set up', () => {
    q.body = null;
    q.page = null;
    q.intimate = { isSuccess: true, data: null };
    renderIt();
    expect(row('body')).toHaveTextContent('Only me');
    expect(row('link-page')).toHaveTextContent('Off');
    expect(row('intimate')).toHaveTextContent('Not set up');
  });

  it('leaves out a row whose data failed to load instead of guessing', () => {
    q.body = { visibility: 'private' };
    q.intimate = { isSuccess: false, data: undefined };
    renderIt();
    expect(row('body')).toBeInTheDocument();
    expect(screen.queryByTestId('also-shared-intimate')).toBeNull();
    expect(screen.queryByTestId('also-shared-dating')).toBeNull();
  });

  it('has no switches of its own', () => {
    q.body = { visibility: 'members' };
    renderIt();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
