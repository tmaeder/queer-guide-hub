import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import type { AvatarDecorData } from '@/lib/avatarDecor';
import { flagById } from '@/lib/flags';

let decor: AvatarDecorData = { flagIds: [], hanky: [] };
vi.mock('@/hooks/useAvatarDecor', () => ({
  useAvatarDecor: () => ({ data: decor }),
}));

vi.mock('@/components/tags/HankyPocket', () => ({
  HankyPocket: ({ side }: { side: string }) => <span data-pocket-side={side} />,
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

  it('draws no ring when ring is off', () => {
    decor = { flagIds: ['progress-pride'], hanky: [] };
    const { container } = render(
      <AvatarDecor userId="u" size={104} ring={false}>
        {child}
      </AvatarDecor>,
    );
    expect(container.querySelector('[data-avatar-ring]')).toBeNull();
    expect(screen.queryByText(/^Flags: /)).toBeNull();
  });

  it('sizes the ring from the size prop, not the wrapper height', () => {
    decor = { flagIds: ['progress-pride'], hanky: [] };
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    const ring = container.querySelector('[data-avatar-ring]')!;
    expect(ring).toHaveAttribute('width', '40');
    expect(ring).toHaveAttribute('height', '40');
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

  it("folds the pin on the labelled colour's own side, not a union of all sides", () => {
    decor = {
      flagIds: [],
      hanky: [
        { colorId: 'navy', side: 'left' },
        { colorId: 'red', side: 'right' },
      ],
    };
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    expect(container.querySelector('[data-pocket-side]')).toHaveAttribute(
      'data-pocket-side',
      'left',
    );
    expect(screen.getByText(/Hanky: Navy blue .*, top/)).toBeInTheDocument();
  });

  it('is decorative only below 32px: one flag, no pin, no label', () => {
    decor = {
      flagIds: ['progress-pride', 'transgender-pride'],
      hanky: [{ colorId: 'navy', side: 'left' }],
    };
    const { container } = render(
      <AvatarDecor userId="u" size={24}>
        {child}
      </AvatarDecor>,
    );
    const ring = container.querySelector('[data-avatar-ring]');
    expect(ring).not.toBeNull();
    expect(container.querySelector('[data-avatar-pin]')).toBeNull();
    expect(container.querySelector('[data-avatar-decor] .sr-only')).toBeNull();
    expect(container.querySelector('[data-avatar-decor]')).not.toHaveAttribute('title');
    expect(ring!.querySelectorAll('circle')).toHaveLength(
      flagById('progress-pride')!.stripes.length,
    );
    expect(ring!.querySelectorAll('path')).toHaveLength(0);
  });

  it('keeps the title and label from 32px up', () => {
    decor = { flagIds: ['progress-pride'], hanky: [] };
    const { container } = render(
      <AvatarDecor userId="u" size={32}>
        {child}
      </AvatarDecor>,
    );
    expect(container.querySelector('[data-avatar-decor]')).toHaveAttribute('title');
    expect(container.querySelector('[data-avatar-decor] .sr-only')).not.toBeNull();
  });

  it('draws a single flag as full circles', () => {
    decor = { flagIds: ['progress-pride'], hanky: [] };
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    const ring = container.querySelector('[data-avatar-ring]')!;
    expect(ring.querySelectorAll('circle')).toHaveLength(
      flagById('progress-pride')!.stripes.length,
    );
    expect(ring.querySelectorAll('path')).toHaveLength(0);
  });

  it('draws two flags as arcs', () => {
    decor = { flagIds: ['progress-pride', 'transgender-pride'], hanky: [] };
    const { container } = render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    const ring = container.querySelector('[data-avatar-ring]')!;
    expect(ring.querySelectorAll('path').length).toBeGreaterThan(0);
    expect(ring.querySelectorAll('circle')).toHaveLength(0);
  });

  it('names at most three flags', () => {
    decor = {
      flagIds: ['rainbow-pride', 'progress-pride', 'transgender-pride', 'bisexual-pride'],
      hanky: [],
    };
    render(
      <AvatarDecor userId="u" size={40}>
        {child}
      </AvatarDecor>,
    );
    const text = screen.getByText(/^Flags: /).textContent ?? '';
    expect(text.split(',')).toHaveLength(3);
  });

  it('pins the hanky at exactly 32px, not at 31px', () => {
    decor = { flagIds: [], hanky: [{ colorId: 'navy', side: 'left' }] };
    const at32 = render(
      <AvatarDecor userId="u" size={32}>
        {child}
      </AvatarDecor>,
    );
    expect(at32.container.querySelector('[data-avatar-pin]')).not.toBeNull();
    at32.unmount();
    const at31 = render(
      <AvatarDecor userId="u" size={31}>
        {child}
      </AvatarDecor>,
    );
    expect(at31.container.querySelector('[data-avatar-pin]')).toBeNull();
  });

  it('is never wired into avatar image generation', () => {
    for (const f of ['src/lib/avatarImage.ts', 'src/hooks/useEnsureAvatarImage.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/avatarDecor|AvatarDecor/);
    }
  });
});
