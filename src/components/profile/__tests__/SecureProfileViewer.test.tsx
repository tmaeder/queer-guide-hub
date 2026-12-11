/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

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

  it('shows spoken languages by name, and hides the About card when there are none', () => {
    const { getByText, queryByText, rerender } = render(
      <MemoryRouter>
        <SecureProfileViewer
          profile={{ id: 'p1', user_id: 'u1', languages: ['de', 'sv', 'xx'] } as never}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    expect(getByText('Languages')).toBeTruthy();
    expect(getByText('German, Swedish')).toBeTruthy();
    rerender(
      <MemoryRouter>
        <SecureProfileViewer
          profile={{ id: 'p1', user_id: 'u1', languages: [] } as never}
          isOwnProfile={false}
        />
      </MemoryRouter>,
    );
    expect(queryByText('Languages')).toBeNull();
  });
});
