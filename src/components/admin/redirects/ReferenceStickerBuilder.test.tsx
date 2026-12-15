import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRIDE_FLAGS, HANKY_CODE } from '@/lib/flags';
import { ReferenceStickerBuilder } from './ReferenceStickerBuilder';

const mocks = vi.hoisted(() => ({
  print: vi.fn(),
  state: { loading: false, error: null as string | null },
}));
vi.mock('@/hooks/useReferenceTaxonomy', () => ({ useReferenceTaxonomyState: () => mocks.state }));
vi.mock('@/lib/redirects/flyerPrint', () => ({ printFlyerDocument: mocks.print }));
vi.mock('@/components/tags/FlagSwatch', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/tags/FlagSwatch')>();
  return { ...original, FlagSwatch: () => <svg /> };
});

beforeEach(() => {
  mocks.print.mockReset().mockResolvedValue(undefined);
  mocks.state = { loading: false, error: null };
});

describe('reference sticker selection', () => {
  it('selects every flag, supports individual deselection and select-all', async () => {
    render(<ReferenceStickerBuilder collection="flags" onClose={vi.fn()} />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(PRIDE_FLAGS.length);
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(screen.getByText(`${PRIDE_FLAGS.length - 1} selected`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Print selected · FLYERALARM' }));
    expect(mocks.print).toHaveBeenCalledOnce();
    const html = mocks.print.mock.calls[0][0];
    expect(html).not.toContain(`data-sticker-id="flag-${PRIDE_FLAGS[0].id}"`);
    expect(html.match(/data-sticker-id=/g)).toHaveLength(PRIDE_FLAGS.length - 1);
    fireEvent.click(screen.getByRole('button', { name: `Select all (${PRIDE_FLAGS.length})` }));
    expect(screen.getByText(`${PRIDE_FLAGS.length} selected`)).toBeInTheDocument();
  });

  it('prints the full hanky catalog as sheets with the selected pocket side', () => {
    render(<ReferenceStickerBuilder collection="hanky" onClose={vi.fn()} />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(HANKY_CODE.length);
    fireEvent.change(screen.getByLabelText('Pocket convention'), { target: { value: 'right' } });
    fireEvent.click(screen.getByRole('button', { name: 'Print selected · A4 sheets' }));
    const html = mocks.print.mock.calls[0][0];
    expect(html).toContain('Right pocket · receiving');
    expect(html).toContain('size:210mm 297mm');
    expect(html.match(/data-sticker-id=/g)).toHaveLength(HANKY_CODE.length);
  });

  it('disables printing an empty selection', () => {
    render(<ReferenceStickerBuilder collection="flags" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.getByRole('button', { name: 'Print selected · FLYERALARM' })).toBeDisabled();
  });

  it('prevents printing an incomplete catalog during loading or failure', () => {
    mocks.state.loading = true;
    const { rerender } = render(<ReferenceStickerBuilder collection="flags" onClose={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading complete');
    expect(screen.queryByRole('checkbox')).toBeNull();
    mocks.state = { loading: false, error: 'offline' };
    rerender(<ReferenceStickerBuilder collection="flags" onClose={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load complete catalog');
    expect(screen.queryByRole('button', { name: 'Print selected · FLYERALARM' })).toBeNull();
  });
});
