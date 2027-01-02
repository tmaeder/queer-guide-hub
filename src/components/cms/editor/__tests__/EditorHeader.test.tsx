/** @vitest-environment jsdom */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getContentType } from '@/config/contentTypeRegistry';
import type { EditorState } from '@/types/cms';
import { EditorHeader } from '../EditorHeader';

const state: EditorState = {
  contentType: 'cities',
  originalData: {},
  isLoading: false,
  activeGroup: 'basic',
  data: { name: 'Zurich', slug: 'zurich' },
  isDirty: true,
  isSaving: false,
  itemId: 'city-1',
  errors: {},
};

function mount(
  onSave = vi.fn(),
  onReset = vi.fn(),
  onClose = vi.fn(),
  publication?: import('@/lib/cms/publication').PublicationResolution,
  onAiAssist?: () => void,
) {
  render(
    <MemoryRouter>
      <TooltipProvider>
        <EditorHeader
          contentType={getContentType('cities')!}
          state={state}
          onSave={onSave}
          onAiAssist={onAiAssist}
          onReset={onReset}
          onClose={onClose}
          publication={publication}
        />
      </TooltipProvider>
    </MemoryRouter>,
  );
}

describe('EditorHeader', () => {
  it('launches AI Assist from tools without leaving a floating button', () => {
    const assist = vi.fn();
    mount(undefined, undefined, undefined, undefined, assist);
    expect(screen.queryByRole('button', { name: 'AI Assist' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Editor tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'AI Assist' }));
    expect(assist).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'AI Assist' })).toBeNull();
  });

  it('keeps Preview beside Save and Reset (with its scope) in the tools', () => {
    const save = vi.fn();
    const reset = vi.fn();
    mount(save, reset);
    expect(screen.getByRole('heading', { name: 'Zurich' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit title' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Editor tools' }));
    expect(screen.getByText(/Panels that save on their own/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Reset form' }));
    expect(reset).toHaveBeenCalledOnce();
  });

  it('shows the authoritative publication state next to the type', () => {
    mount(vi.fn(), vi.fn(), vi.fn(), {
      kind: 'resolved',
      state: 'published',
      model: 'record',
      source: 'record',
      notes: [],
      inReview: false,
    });
    expect(screen.getByTestId('header-publication').textContent).toBe('Published');
  });

  it('never shows Draft when the status could not be loaded', () => {
    mount(vi.fn(), vi.fn(), vi.fn(), { kind: 'error', message: 'x' });
    expect(screen.getByTestId('header-publication').textContent).toBe('Status unavailable');
  });

  it('preserves unsaved-change protection when closing', () => {
    const close = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    mount(vi.fn(), vi.fn(), close);
    fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    expect(confirm).toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});
