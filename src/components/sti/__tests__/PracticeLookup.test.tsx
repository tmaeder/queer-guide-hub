import { describe, expect, it } from 'vitest';
import { useState } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';
import { PracticeLookup } from '../PracticeLookup';
import type { Cell, Practice, Sti } from '@/lib/stiGuideModel';

const RIMMING: Practice = { slug: 'rimming', label: 'Rimming', group: 'anorectal' };
const KISSING: Practice = { slug: 'kissing', label: 'Kissing', group: 'oral_touching' };
const HEP_A: Sti = { id: 'a', slug: 'hepatitis-a', name: 'Hepatitis A', pathogen: 'virus' };
const HIV: Sti = { id: 'h', slug: 'hiv', name: 'HIV', pathogen: 'virus' };
const CELLS: Cell[] = [{ tag: 'a', practice: 'rimming', risk: 'high', severity: 1, blood: false }];

function Harness() {
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <PracticeLookup
      stis={[HEP_A, HIV]}
      groups={[
        { group: 'anorectal', practices: [RIMMING] },
        { group: 'oral_touching', practices: [KISSING] },
      ]}
      cells={CELLS}
      methodsBySti={new Map([['a', [{ slug: 'vaccine', label: 'Vaccination' }]]])}
      picked={picked}
      onPickedChange={setPicked}
    />
  );
}

describe('PracticeLookup', () => {
  it('shows what a practice exposes you to, and what it does not document', () => {
    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Rimming' }));
    expect(screen.getByRole('button', { name: 'Rimming' })).toHaveAttribute('aria-pressed', 'true');
    const result = screen.getByTestId('practice-exposures');
    expect(result).toHaveTextContent('Hepatitis A');
    expect(result).toHaveTextContent('Vaccination');
    // HIV has no rimming row in this fixture: listed as no documented route.
    expect(result).toHaveTextContent(/HIV/);
    expect(result).toHaveTextContent(/zero risk/);
  });
});
