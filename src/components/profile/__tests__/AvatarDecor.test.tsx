import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import type { AvatarDecorData } from '@/lib/avatarDecor';

let decor: AvatarDecorData = { flagIds: [], hanky: [] };
vi.mock('@/hooks/useAvatarDecor', () => ({
  useAvatarDecor: () => ({ data: decor }),
}));

import { AvatarDecor } from '@/components/profile/AvatarDecor';

const child = <span data-testid="face">face</span>;

describe('AvatarDecor', () => {
  beforeEach(() => {
    decor = { flagIds: [], hanky: [] };
  });

  it('renders only the avatar when there is nothing to show', () => {
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    expect(screen.getByTestId('face')).toBeInTheDocument();
    expect(container.querySelector('[data-avatar-decor]')).toBeNull();
  });

  it('draws a ring and names the flags', () => {
    decor = { flagIds: ['progress-pride', 'transgender-pride'], hanky: [] };
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    expect(container.querySelector('[data-avatar-ring]')).not.toBeNull();
    expect(container.querySelector('[data-avatar-pin]')).toBeNull();
    expect(screen.getByText(/^Flags: /)).toHaveClass('sr-only');
  });

  it('ignores unknown flag ids', () => {
    decor = { flagIds: ['not-a-flag'], hanky: [] };
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    expect(container.querySelector('[data-avatar-decor]')).toBeNull();
  });

  it('pins the pocket at 32px and above, with its colour named', () => {
    decor = { flagIds: [], hanky: [{ colorId: 'navy', side: 'left' }] };
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    expect(container.querySelector('[data-avatar-pin]')).not.toBeNull();
    expect(screen.getByText(/Hanky: Navy blue/)).toBeInTheDocument();
  });

  it('drops the pin and keeps one flag below 32px', () => {
    decor = {
      flagIds: ['progress-pride', 'transgender-pride'],
      hanky: [{ colorId: 'navy', side: 'left' }],
    };
    const { container } = render(
      <AvatarDecor userId="u" size={24}>
        {child}
      </AvatarDecor>,
    );
    expect(container.querySelector('[data-avatar-pin]')).toBeNull();
    expect(screen.getByText(/^Flags: [^,]+\.$/)).toBeInTheDocument();
  });

  it('is never wired into avatar image generation', () => {
    for (const f of ['src/lib/avatarImage.ts', 'src/hooks/useEnsureAvatarImage.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/avatarDecor|AvatarDecor/);
    }
  });
});
