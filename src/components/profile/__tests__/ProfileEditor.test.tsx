/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Link, useSearchParams } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const state = vi.hoisted(() => ({ updateProfile: vi.fn(), navigate: vi.fn(), onClose: vi.fn() }));
vi.mock('@/components/profile/settings/DatingMatchingEditor', () => ({
  DatingMatchingEditor: () => <div>Matching editor</div>,
}));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => state.navigate }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'alex@example.com' }, hasPasskey: false }),
}));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({ updateProfile: state.updateProfile, refetchProfile: vi.fn() }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/components/profile/settings/BasicInfoTab', () => ({
  BasicInfoTab: ({
    formData,
    onChange,
  }: {
    formData: { bio: string };
    onChange: (field: string, value: string) => void;
  }) => (
    <input
      aria-label="Bio"
      value={formData.bio}
      onChange={(event) => onChange('bio', event.target.value)}
    />
  ),
}));
vi.mock('@/components/profile/settings/IdentityTab', () => ({
  IdentityTab: () => <div>Identity editor</div>,
}));
vi.mock('@/components/profile/settings/PrivacyTab', () => ({
  PrivacyTab: () => <div>Privacy editor</div>,
}));
vi.mock('@/components/profile/settings/BlueskyConnect', () => ({ BlueskyConnect: () => null }));
vi.mock('@/components/profile/settings/ModerationSettings', () => ({
  ModerationSettings: () => null,
}));
vi.mock('@/components/profile/settings/DangerZone', () => ({ DangerZone: () => null }));
vi.mock('@/components/profile/settings/TwoFactorSettings', () => ({
  TwoFactorSettings: () => <div>Two-factor sign-in</div>,
}));
vi.mock('@/components/security/BackupKeySettings', () => ({
  BackupKeySettings: () => <div>Backup key</div>,
}));
vi.mock('@/components/profile/settings/SecurityOverview', () => ({
  SecurityOverview: ({
    onPrivacyChange,
  }: {
    onPrivacyChange: (field: string, value: boolean) => void;
  }) => (
    <div>
      Your protections
      <button type="button" onClick={() => onPrivacyChange('quick_exit', true)}>
        Quick exit button
      </button>
    </div>
  ),
}));
vi.mock('@/components/profile/settings/AlsoShared', () => ({
  AlsoShared: () => <div>Also shared</div>,
}));
vi.mock('@/components/profile/settings/DatingStatus', () => ({
  DatingStatus: () => <p>Dating status</p>,
}));
vi.mock('@/components/profile/settings/SosContactsSettings', () => ({
  SosContactsSettings: () => null,
}));
vi.mock('@/components/profile/settings/WhereSignedIn', () => ({
  WhereSignedIn: () => <div>Where you're signed in</div>,
}));
vi.mock('@/components/auth/PasskeyButton', () => ({ PasskeyButton: () => null }));
vi.mock('@/components/profile/settings/RemovePasskeyButton', () => ({
  RemovePasskeyButton: () => null,
}));
vi.mock('@/components/profile/PhotoGallery', () => ({ PhotoGallery: () => null }));
vi.mock('@/components/people/InterestPicker', () => ({
  InterestPicker: () => <section aria-label="What are you into?" />,
}));
vi.mock('@/components/profile/settings/LinkPageSettings', () => ({ LinkPageSettings: () => null }));
vi.mock('@/components/kinks/KinkVisibilitySettings', () => ({
  KinkVisibilitySettings: () => null,
}));
vi.mock('@/components/profile/settings/BlockedUsersSettings', () => ({
  BlockedUsersSettings: () => null,
}));
vi.mock('@/components/profile/settings/ContentConsentSettings', () => ({
  ContentConsentSettings: () => null,
}));
vi.mock('@/components/profile/settings/DisplaySettings', () => ({ DisplaySettings: () => null }));
vi.mock('@/components/profile/BodyProfileEditor', () => ({ BodyProfileEditor: () => null }));
vi.mock('@/components/profile/IntimateTab', () => ({
  IntimateTab: () => <div>Dating editor</div>,
}));
vi.mock('@/components/profile/TravelPreferencesEditor', () => ({
  TravelPreferencesEditor: () => null,
}));
vi.mock('@/components/status/StatusEditor', () => ({ StatusEditor: () => null }));
vi.mock('@/components/profile/AvatarChooser', () => ({
  AvatarChooser: () => <div>Avatar editor</div>,
}));
vi.mock('@/components/profile/UsernamePanel', () => ({ UsernamePanel: () => null }));
vi.mock('@/components/profile/ChangePasswordPanel', () => ({
  ChangePasswordPanel: () => <input aria-label="New password" />,
}));
vi.mock('@/components/profile/NewsletterSettings', () => ({
  NewsletterSettings: () => <section aria-label="Newsletters and updates" />,
}));
vi.mock('@/components/profile/settings/VibesLanguagesEditor', () => ({
  VibesLanguagesEditor: () => <div>Vibes & languages</div>,
}));
vi.mock('@/components/profile/settings/VerificationTab', () => ({
  VerificationTab: () => <div>Authenticity level</div>,
}));
vi.mock('@/components/profile/TravelForwardingSettings', () => ({
  TravelForwardingSettings: () => null,
}));
vi.mock('@/components/profile/settings/NotificationsGrid', () => ({
  NotificationsGrid: () => <table aria-label="Notifications by event and channel" />,
}));
vi.mock('@/components/trips/DocumentsList', () => ({ DocumentsList: () => null }));

import Settings from '../ProfileEditor';
import { profileEditorSection } from '@/lib/profileEditing';

function Editor() {
  const [params] = useSearchParams();
  return (
    <Settings
      section={profileEditorSection(params.get('edit')) ?? 'profile'}
      onClose={state.onClose}
    />
  );
}

let queryClient: QueryClient;

function renderAt(path = '/user/u1?edit=profile') {
  // The editor reads the query client to invalidate ['avatar-decor'] on save,
  // so every render needs the provider the real app always supplies.
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Editor />
        <Link to="/user/u1?edit=privacy">Open privacy</Link>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Settings workspace', () => {
  beforeEach(() => {
    state.updateProfile.mockReset().mockResolvedValue({ error: null });
    state.onClose.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('renders one contextual editor and claims no save before anything is edited', () => {
    renderAt();
    expect(screen.getByRole('heading', { name: 'Profile' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.queryByText('Profile changes saved')).toBeNull();
  });

  it.each([
    ['?edit=privacy', 'Privacy editor'],
    ['?edit=dating', 'Dating editor'],
    ['?edit=avatar', 'Avatar editor'],
  ])('preserves the %s editor deep link', (query, editor) => {
    renderAt(`/user/u1${query}`);
    expect(screen.getByText(editor)).toBeTruthy();
  });

  it('shows security as four cards and opens the password form on demand', () => {
    renderAt('/user/u1?edit=security');
    expect(screen.getByRole('heading', { name: 'Sign-in & security' })).toBeTruthy();
    expect(screen.getByText('Your protections')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sign-in methods' })).toBeTruthy();
    expect(screen.getByText('Two-factor sign-in')).toBeTruthy();
    expect(screen.getByText("Where you're signed in")).toBeTruthy();
    expect(screen.getByText('Backup key')).toBeTruthy();
    // The handle moved to Profile, next to the name.
    expect(screen.queryByRole('heading', { name: 'Username' })).toBeNull();
    const password = screen.getByRole('button', { name: 'Change password' });
    expect(password).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(password);
    expect(password).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('textbox', { name: 'New password' })).toBeVisible();
  });

  it('puts the username in Profile, where a link to the field can reach it', () => {
    renderAt('/user/u1?edit=profile');
    expect(screen.getByRole('heading', { name: 'Username' })).toBeTruthy();
    expect(document.getElementById('settings-username')).toBeTruthy();
  });

  it('asks "What are you into?" once, in Profile', () => {
    renderAt('/user/u1?edit=profile');
    expect(screen.getAllByRole('region', { name: 'What are you into?' })).toHaveLength(1);
  });

  it('keeps Travel free of vibes, interests and the mirror card', () => {
    renderAt('/user/u1?edit=travel');
    expect(screen.queryByText('Vibes')).toBeNull();
    expect(screen.queryByRole('region', { name: 'What are you into?' })).toBeNull();
    // Spoken languages moved to the Details card of the profile section.
    expect(screen.queryByText('Languages I speak')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review search preferences' })).toBeNull();
  });

  it('holds verification and the data tools in Your account', () => {
    renderAt('/user/u1?edit=data');
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeTruthy();
    expect(screen.getByText('Authenticity level')).toBeTruthy();
  });

  it('splits privacy into who sees you and what you see', () => {
    renderAt('/user/u1?edit=privacy');
    const who = screen.getByRole('region', { name: 'Who sees you' });
    expect(who).toHaveTextContent('Privacy editor');
    expect(who).toHaveTextContent('Also shared');
    expect(screen.getByRole('region', { name: 'What you see' })).toBeTruthy();
  });

  it('puts notifications in one table, with newsletters beside it', () => {
    renderAt('/user/u1?edit=notifications');
    expect(screen.getByRole('table', { name: 'Notifications by event and channel' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Newsletters and updates' })).toBeTruthy();
  });

  it('opens Dating with its status line', () => {
    renderAt('/user/u1?edit=dating');
    expect(screen.getByText('Dating status')).toBeTruthy();
  });

  it('maps the retired account section onto sign-in & security', () => {
    renderAt('/user/u1?edit=account');
    expect(screen.getByRole('heading', { name: 'Sign-in & security' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Jump to account settings' })).toBeNull();
  });

  it('follows a new section link within the mounted workspace and keeps only one editor open', () => {
    renderAt('/user/u1?edit=profile');
    expect(screen.getByRole('textbox', { name: 'Bio' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Open privacy' }));
    expect(screen.getByText('Privacy editor')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Bio' })).toBeNull();
  });

  it('debounces profile changes and reports a successful autosave', async () => {
    vi.useFakeTimers();
    renderAt('/user/u1?edit=profile');
    fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
      target: { value: 'My updated bio' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');
    expect(state.updateProfile).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(state.updateProfile).toHaveBeenCalledTimes(1);
    expect(state.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ bio: 'My updated bio' }),
    );
    // No control edits these; writing the values loaded with the page would
    // overwrite a change made elsewhere since.
    const payload = state.updateProfile.mock.calls[0][0];
    expect(payload).not.toHaveProperty('phone');
    expect(payload).not.toHaveProperty('website');
    expect(payload).not.toHaveProperty('age_range');
    expect(screen.getByRole('status')).toHaveTextContent('Profile changes saved');
  });

  it('drops the cached avatar decor after a successful save', async () => {
    vi.useFakeTimers();
    renderAt('/user/u1?edit=profile');
    // identity_flags and privacy_settings.decorate_avatar both feed the ring
    // and the hanky pin, whose query holds a 5-minute staleTime.
    queryClient.setQueryData(['avatar-decor', 'u1', 'u1'], { flagIds: ['bi'], hanky: [] });
    expect(queryClient.getQueryState(['avatar-decor', 'u1', 'u1'])?.isInvalidated).toBe(false);

    fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
      target: { value: 'My updated bio' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(state.updateProfile).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryState(['avatar-decor', 'u1', 'u1'])?.isInvalidated).toBe(true);
  });

  it('keeps the cached avatar decor when the save fails', async () => {
    vi.useFakeTimers();
    state.updateProfile.mockResolvedValue({ error: 'nope', errorKind: 'other' });
    renderAt('/user/u1?edit=profile');
    queryClient.setQueryData(['avatar-decor', 'u1', 'u1'], { flagIds: ['bi'], hanky: [] });

    fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
      target: { value: 'My updated bio' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(state.updateProfile).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryState(['avatar-decor', 'u1', 'u1'])?.isInvalidated).toBe(false);
  });

  it('shows that a security switch was saved', async () => {
    vi.useFakeTimers();
    renderAt('/user/u1?edit=security');
    fireEvent.click(screen.getByRole('button', { name: 'Quick exit button' }));
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(state.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        privacy_settings: expect.objectContaining({ quick_exit: true }),
      }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Profile changes saved');
  });
  it('flushes pending changes before closing', async () => {
    renderAt();
    fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
      target: { value: 'Pending edit' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    });
    expect(state.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ bio: 'Pending edit' }),
    );
    expect(state.onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the editor open when the final save fails', async () => {
    state.updateProfile.mockResolvedValue({ error: 'Failed', errorKind: 'unknown' });
    renderAt();
    fireEvent.change(screen.getByRole('textbox', { name: 'Bio' }), {
      target: { value: 'Pending edit' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    });
    expect(state.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Save failed');
  });
});
