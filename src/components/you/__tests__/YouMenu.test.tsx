/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const savePending = vi.fn().mockResolvedValue(true);
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u-1' }, signOut: vi.fn() }) }));
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: null }) }));
vi.mock('@/hooks/useSosCount', () => ({ useSosCount: () => ({ ready: true, on: 4, total: 5 }) }));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: false, isModerator: false }),
}));
// The editor has its own specs; here only that the chosen section opens in place.
vi.mock('@/components/profile/ProfileEditor', async () => {
  const { useImperativeHandle } = await import('react');
  function MockEditor({ section, editorRef }: { section: string; editorRef: React.Ref<unknown> }) {
    useImperativeHandle(editorRef, () => ({ savePending }));
    return <div data-testid="editor">{section}</div>;
  }
  return { default: MockEditor };
});

import { YouMenuBody } from '../YouMenu';
import { SETTINGS_GROUPS } from '@/components/profile/settingsNav';

describe('You menu', () => {
  it('opens a settings section in place and Back saves before returning', async () => {
    render(
      <MemoryRouter>
        <YouMenuBody onNavigate={() => {}} editorHeight="" />
      </MemoryRouter>,
    );
    const sections = screen.getByRole('navigation', { name: 'Settings sections' });
    // One line per group plus one station per section, all in the DOM.
    expect(sections.querySelectorAll('[data-section]')).toHaveLength(
      SETTINGS_GROUPS.flatMap((g) => g.sections).length,
    );
    expect(sections.querySelectorAll('[aria-expanded]')).toHaveLength(SETTINGS_GROUPS.length);
    // Lines start collapsed; opening one reveals its stations.
    expect(screen.queryByRole('button', { name: 'Notifications' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Preferences/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(await screen.findByTestId('editor')).toHaveTextContent('notifications');
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(savePending).toHaveBeenCalled();
    expect(screen.queryByTestId('editor')).toBeNull();
    // Back returns to the same open line.
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('keeps SOS contacts under Account, with how many friends get the SOS', async () => {
    render(
      <MemoryRouter>
        <YouMenuBody onNavigate={() => {}} editorHeight="" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: /^SOS contacts/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Account/ }));
    const station = screen.getByRole('button', { name: /^SOS contacts/ });
    expect(station).toHaveTextContent('friends get your SOS');
    await userEvent.click(station);
    expect(await screen.findByTestId('editor')).toHaveTextContent('sos');
  });
});
