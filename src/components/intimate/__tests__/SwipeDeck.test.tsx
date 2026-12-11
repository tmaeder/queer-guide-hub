/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { SwipeDeck, type SwipeableCard } from '../SwipeDeck';
import { deckBodyLine } from '@/lib/intimate/tileMeta';

const CARDS: SwipeableCard[] = [
  { id: 'a', display_name: 'Sam', role: ['vers-top'], age_band: '25-29', body_type: 'bear' },
  { id: 'b', display_name: 'Kai' },
];

const renderDeck = (cards = CARDS) => {
  const onLike = vi.fn();
  const onPass = vi.fn();
  render(
    <MemoryRouter>
      <SwipeDeck cards={cards} onLike={onLike} onPass={onPass} />
      <input aria-label="Search interests" />
    </MemoryRouter>,
  );
  return { onLike, onPass };
};

describe('SwipeDeck', () => {
  it('names the person in each action and links to their profile', () => {
    const { onLike, onPass } = renderDeck();

    expect(screen.getByText('2 people left')).toBeInTheDocument();
    expect(screen.getByText('Vers top · 25–29')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Open Sam's profile" })).toHaveAttribute(
      'href',
      '/user/a/dating',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Like Sam' }));
    expect(onLike).toHaveBeenCalledWith('a');
    fireEvent.click(screen.getByRole('button', { name: 'Pass on Sam' }));
    expect(onPass).toHaveBeenCalledWith('a');
  });

  it('acts on arrow keys, but not while typing in a filter field', () => {
    const { onLike, onPass } = renderDeck();

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Search interests' }), {
      key: 'ArrowLeft',
    });
    expect(onPass).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(onLike).toHaveBeenCalledWith('a');
  });

  it('says plainly when the deck is empty', () => {
    renderDeck([]);
    expect(screen.getByText('No one left in your deck.')).toBeInTheDocument();
  });

  it('formats body type and height', () => {
    expect(deckBodyLine({ body_type: 'bear', height_cm: 182 })).toBe('Bear · 182 cm');
    expect(deckBodyLine({ body_type: null, height_cm: null })).toBe('');
  });
});
