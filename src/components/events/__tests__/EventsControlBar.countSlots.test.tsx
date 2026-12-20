import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EventsControlBar } from '../EventsControlBar';

/**
 * /events loads the preset counts after the first paint. Without a reserved
 * slot each count widened its chip on arrival and pushed every chip after it
 * sideways (CLS ~0.004 per load). PresetChips can reserve the slot; this
 * guards that the page's control bar actually asks it to.
 */
function renderBar() {
  render(
    <EventsControlBar
      search=""
      onSearchChange={vi.fn()}
      onSearchSubmit={vi.fn()}
      activePreset={null}
      onPresetSelect={vi.fn()}
      presetCounts={undefined}
      showPast={false}
      onToggleShowPast={vi.fn()}
      sheetFilterCount={0}
      onOpenFilters={vi.fn()}
      filtersOpen={false}
    />,
  );
}

describe('EventsControlBar — preset count slots', () => {
  it('reserves a count slot on each counted chip before the counts load', () => {
    renderBar();
    for (const name of [/Tonight/i, /This weekend/i, /Next 7 days/i]) {
      expect(screen.getByRole('tab', { name }).querySelector('[data-count-slot]')).not.toBeNull();
    }
    expect(
      screen.getByRole('tab', { name: /Free/i }).querySelector('[data-count-slot]'),
    ).toBeNull();
  });
});
