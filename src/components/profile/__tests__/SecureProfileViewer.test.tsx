/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

// The viewer's own row. Default: signed in as u1 with no languages.
let viewer: { user_id: string; languages: string[] } | null = { user_id: 'u1', languages: [] };
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: viewer }) }));

import { SecureProfileViewer } from '../SecureProfileViewer';

describe('SecureProfileViewer', () => {
  it('renders', () => {
    const { container } = render(
      <MemoryRouter>
        <SecureProfileViewer
          profile={{ id: 'p1', user_id: 'u1', display_name: 'X' } as never}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });

  it('shows spoken languages by name, and no row when there are none', () => {
    const { getByText, queryByText, container, rerender } = render(
      <MemoryRouter>
        <SecureProfileViewer
          profile={{ id: 'p1', user_id: 'u1', languages: ['de', 'sv', 'xx'] } as never}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    expect(getByText('Speaks')).toBeTruthy();
    // Names render one span each; read the cell as a reader would.
    expect(container.querySelector('dd')?.textContent).toBe('German, Swedish');
    rerender(
      <MemoryRouter>
        <SecureProfileViewer
          profile={{ id: 'p1', user_id: 'u1', languages: [] } as never}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    expect(queryByText('Speaks')).toBeNull();
  });

  const renderMember = (profile: Record<string, unknown>) =>
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <SecureProfileViewer profile={profile as never} isOwnProfile={false} />
        </MemoryRouter>
      </I18nextProvider>,
    );

  it('lists languages the viewer also speaks first and says so', () => {
    viewer = { user_id: 'viewer', languages: ['de', 'en'] };
    const { getByText, container } = renderMember({
      user_id: 'u2',
      languages: ['sv', 'de', 'fr'],
    });
    expect(getByText('You both speak German')).toBeTruthy();
    const dd = container.querySelector('dd');
    expect(dd?.textContent?.startsWith('German, Swedish, French')).toBe(true);
  });

  it('says nothing when no language is shared', () => {
    viewer = { user_id: 'viewer', languages: ['ja'] };
    const { queryByText, container } = renderMember({ user_id: 'u2', languages: ['de', 'sv'] });
    expect(container.querySelector('dd')?.textContent).toBe('German, Swedish');
    expect(queryByText(/You both speak/)).toBeNull();
  });

  it('says nothing on your own profile, whatever lens is on', () => {
    viewer = { user_id: 'u2', languages: ['de'] };
    const { queryByText } = renderMember({ user_id: 'u2', languages: ['de'] });
    expect(queryByText(/You both speak/)).toBeNull();
  });

  it('says nothing to a signed-out reader', () => {
    viewer = null;
    const { queryByText } = renderMember({ user_id: 'u2', languages: ['de'] });
    expect(queryByText(/You both speak/)).toBeNull();
  });
});
