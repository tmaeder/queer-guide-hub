import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StickerPicker } from '../StickerPicker';
import { STICKER_PACKS, stickerCode } from '@/lib/chatStickers';

const open = (onSelect = vi.fn()) => {
  render(<StickerPicker onSelect={onSelect} trigger={<button type="button">Stickers</button>} />);
  fireEvent.click(screen.getByRole('button', { name: 'Stickers' }));
  return onSelect;
};

beforeEach(() => localStorage.clear());

describe('StickerPicker', () => {
  it('switches packs by name', () => {
    open();
    const pack = STICKER_PACKS[2];
    fireEvent.click(screen.getByRole('tab', { name: pack.label }));
    expect(screen.getByRole('tab', { name: pack.label })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('tabpanel')).getAllByRole('button')).toHaveLength(
      pack.stickers.length,
    );
  });

  it('searches sticker names across all packs', () => {
    open();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search stickers' }), {
      target: { value: 'daddy' },
    });
    const names = within(screen.getByRole('tabpanel'))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(names.length).toBeGreaterThan(2);
    for (const n of names) expect(n?.toLowerCase()).toContain('daddy');
    expect(screen.queryByRole('tablist')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzzz' } });
    expect(screen.getByText('No stickers match.')).toBeInTheDocument();
  });

  it('sends the sticker code and lists it under Recent next time', () => {
    const onSelect = open();
    const pack = STICKER_PACKS[0],
      s = pack.stickers[1];
    fireEvent.click(screen.getByRole('button', { name: s.label }));
    expect(onSelect).toHaveBeenCalledWith(stickerCode(pack.id, s.id));
    fireEvent.click(screen.getByRole('button', { name: 'Stickers' }));
    expect(screen.getByRole('tab', { name: 'Recent' })).toHaveAttribute('aria-selected', 'true');
    expect(
      within(screen.getByRole('tabpanel'))
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([s.label]);
  });

  it('moves focus through the grid with arrow keys', () => {
    open();
    const buttons = within(screen.getByRole('tabpanel')).getAllByRole('button');
    buttons[0].focus();
    fireEvent.keyDown(buttons[0], { key: 'ArrowRight' });
    expect(buttons[1]).toHaveFocus();
    fireEvent.keyDown(buttons[1], { key: 'ArrowDown' });
    expect(buttons[5]).toHaveFocus();
  });
});
