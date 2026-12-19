import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { ICON_DEFS } from '../iconDefs';
import { TRANSIT_ICON_PATHS } from '../transitIconPaths';

/**
 * Vitest normally gets every icon in the startup table. This suite replaces
 * the two halves with the APP split so the deferred path is what is tested.
 */
const rest = vi.fn<() => Promise<{ default: Record<string, unknown> }>>();
vi.mock('virtual:qg-icons-core', () => ({
  default: { search: [TRANSIT_ICON_PATHS.search, ICON_DEFS.search.hex] },
}));
vi.mock('virtual:qg-icons-rest', () => rest());

async function fresh() {
  vi.resetModules();
  return {
    ...(await import('../TransitIcon')),
    ...(await import('../iconRegistry')),
  };
}

afterEach(() => rest.mockReset());

describe('icon registry (deferred icons)', () => {
  it('draws a startup icon on the first render without fetching the rest', async () => {
    const { TransitIcon } = await fresh();
    const { container } = render(<TransitIcon name="search" />);
    expect(container.querySelector('path')?.getAttribute('d')).toBe(TRANSIT_ICON_PATHS.search);
    expect(rest).not.toHaveBeenCalled();
  });

  it('holds an empty box for a deferred icon, then draws it when the chunk arrives', async () => {
    let resolve!: (v: { default: Record<string, unknown> }) => void;
    rest.mockImplementation(() => new Promise((r) => (resolve = r)));
    const { TransitIcon } = await fresh();
    const { container } = render(<TransitIcon name="star" size={24} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('width')).not.toBeNull();
    expect(container.querySelector('path')).toBeNull();
    // The missing icon asked for the deferred chunk.
    await vi.waitFor(() => expect(rest).toHaveBeenCalled());
    await act(async () =>
      resolve({ default: { star: [TRANSIT_ICON_PATHS.star, ICON_DEFS.star.hex] } }),
    );
    expect(container.querySelector('path')?.getAttribute('d')).toBe(TRANSIT_ICON_PATHS.star);
  });
});
