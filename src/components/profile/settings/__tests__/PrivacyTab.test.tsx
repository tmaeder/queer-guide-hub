/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import { PrivacyTab } from '../PrivacyTab';

const formData = {
  privacy_settings: {
    profile_visibility: 'public',
    identity_visibility: 'friends',
    relationships_visibility: 'friends',
    travel_visibility: 'public',
  },
} as never;

describe('PrivacyTab', () => {
  it('renders', () => {
    const { container } = render(
      <PrivacyTab formData={formData} hasPasskey={false} onPrivacyChange={vi.fn()} />,
    );
    expect(container).toBeTruthy();
  });

  it('turns the flag ring on', async () => {
    const onPrivacyChange = vi.fn();
    render(<PrivacyTab formData={formData} hasPasskey={false} onPrivacyChange={onPrivacyChange} />);
    const sw = screen.getByRole('switch', { name: /show my flags on my avatar/i });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(onPrivacyChange).toHaveBeenCalledWith('flags_on_avatar', true);
  });

  it('shows the hanky switch only to hanky wearers', () => {
    const { rerender } = render(
      <PrivacyTab formData={formData} hasPasskey={false} onPrivacyChange={vi.fn()} />,
    );
    expect(screen.queryByRole('switch', { name: /hanky pocket on my avatar/i })).toBeNull();
    rerender(
      <PrivacyTab
        formData={formData}
        hasPasskey={false}
        onPrivacyChange={vi.fn()}
        showHankyToggle
      />,
    );
    expect(screen.getByRole('switch', { name: /hanky pocket on my avatar/i })).toBeInTheDocument();
  });
});
