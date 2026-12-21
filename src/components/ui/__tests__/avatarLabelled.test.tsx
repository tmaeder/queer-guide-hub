import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';

let viewer = { affirmed: false, adultContentEnabled: false };
vi.mock('@/hooks/useSocialModeration', () => ({
  useSocialModeration: () => ({ adultContentEnabled: viewer.adultContentEnabled, labelPrefs: {} }),
}));
vi.mock('@/hooks/useAgeAffirmation', () => ({
  useAgeAffirmation: () => ({ affirmed: viewer.affirmed }),
}));

import { Avatar, AvatarFallback, AvatarImage } from '../avatar';

// jsdom never loads images: resolve every Image() immediately.
beforeEach(() => {
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
});

const draw = async (src: string) => {
  render(
    <Avatar>
      <AvatarImage src={src} alt="photo" />
      <AvatarFallback>fallback</AvatarFallback>
    </Avatar>,
  );
  await act(async () => {});
};

describe('AvatarImage with a content label', () => {
  it('shows the fallback, not the photo, while adult content is off', async () => {
    viewer = { affirmed: false, adultContentEnabled: false };
    await draw('https://img.queer.guide/a.webp#qg-labels=porn');
    expect(screen.queryByAltText('photo')).toBeNull();
    expect(screen.getByText('fallback')).toBeInTheDocument();
  });

  it('blurs it once adult content is on', async () => {
    viewer = { affirmed: true, adultContentEnabled: true };
    await draw('https://img.queer.guide/a.webp#qg-labels=porn');
    expect(screen.getByAltText('photo').className).toMatch(/blur/);
  });

  it('leaves unlabelled photos alone', async () => {
    viewer = { affirmed: false, adultContentEnabled: false };
    await draw('https://img.queer.guide/a.webp');
    expect(screen.getByAltText('photo').className).not.toMatch(/blur/);
  });
});
