import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { SaveBar, SaveBarProvider } from '../SaveBar';
import { useSaveBarPart } from '../saveBarContext';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, fallback: string | { defaultValue: string; parts?: string }) =>
      typeof fallback === 'string'
        ? fallback
        : fallback.defaultValue.replace('{{parts}}', fallback.parts ?? ''),
  }),
}));

function Part({
  id,
  label,
  save,
}: {
  id: string;
  label: string;
  save: () => Promise<string | null>;
}) {
  const [dirty, setDirty] = useState(false);
  useSaveBarPart(id, label, dirty, async () => {
    const error = await save();
    if (!error) setDirty(false);
    return error;
  });
  return (
    <button type="button" onClick={() => setDirty(true)}>
      edit {label}
    </button>
  );
}

function Section(props: {
  first: () => Promise<string | null>;
  second: () => Promise<string | null>;
}) {
  return (
    <SaveBarProvider>
      <Part id="a" label="Matching preferences" save={props.first} />
      <Part id="b" label="Intimate profile" save={props.second} />
      <SaveBar />
    </SaveBarProvider>
  );
}

describe('SaveBar', () => {
  it('stays away until a part changes, then names what changed', () => {
    render(<Section first={vi.fn()} second={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'edit Intimate profile' }));
    fireEvent.click(screen.getByRole('button', { name: 'edit Matching preferences' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Unsaved changes: Matching preferences, Intimate profile',
    );
  });

  it('saves every changed part with one button, and only those', async () => {
    const first = vi.fn().mockResolvedValue(null);
    const second = vi.fn().mockResolvedValue(null);
    render(<Section first={first} second={second} />);
    fireEvent.click(screen.getByRole('button', { name: 'edit Intimate profile' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved.'));
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('stops at the first part that fails and keeps the rest unsaved', async () => {
    const first = vi.fn().mockResolvedValue('Choose at least one option.');
    const second = vi.fn().mockResolvedValue(null);
    render(<Section first={first} second={second} />);
    fireEvent.click(screen.getByRole('button', { name: 'edit Matching preferences' }));
    fireEvent.click(screen.getByRole('button', { name: 'edit Intimate profile' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose at least one option.');
    expect(second).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });
});
