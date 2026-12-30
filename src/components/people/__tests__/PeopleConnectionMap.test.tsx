import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { PeopleConnectionMap } from '../PeopleConnectionMap';

const { map } = vi.hoisted(() => ({ map: vi.fn() }));
vi.mock('@/components/map/MapShell', () => ({
  MapShell: (props: unknown) => {
    map(props);
    return null;
  },
}));

describe('Meet gathering-place map', () => {
  it('uses the selected public city and prevents auto-flying to the viewer instead', () => {
    render(<PeopleConnectionMap center={[8.54, 47.37]} />);
    expect(map).toHaveBeenCalledWith(
      expect.objectContaining({
        initialCenter: [8.54, 47.37],
        initialZoom: 12,
        skipAutoFly: true,
        configOverride: expect.objectContaining({
          lines: ['M', 'E'],
          areaLayers: ['neighbourhoods'],
          enableUrlState: false,
        }),
      }),
    );
  });
});
