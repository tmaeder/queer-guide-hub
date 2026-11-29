import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';

vi.mock('@/hooks/useMedicalText', () => ({
  useMedicalText: () => (en?: string | null) =>
    en === 'Can be fatal.' ? 'Kann tödlich sein.' : undefined,
}));

const { SourcedText } = await import('../SourcedText');

describe('SourcedText', () => {
  it('shows the translation, marked, with the original one tap away', () => {
    renderWithProviders(<SourcedText text="Can be fatal." from="FRANK" />);
    expect(screen.getByText('Kann tödlich sein.')).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: /show original/i });
    fireEvent.click(toggle);
    expect(screen.getByText('Can be fatal.')).toBeInTheDocument();
    expect(screen.queryByText('Kann tödlich sein.')).toBeNull();
  });

  it('renders untranslated text plainly, with no marker', () => {
    renderWithProviders(<SourcedText text="Not in the file." from="FRANK" />);
    expect(screen.getByText('Not in the file.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
