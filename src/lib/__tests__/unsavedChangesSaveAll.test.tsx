import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { saveAllUnsaved, unsavedChangeLabels, useUnsavedChanges } from '../unsavedChanges';

function Card({
  id,
  dirty,
  save,
}: {
  id: string;
  dirty: boolean;
  save?: () => Promise<string | null>;
}) {
  useUnsavedChanges(id, id, dirty, save);
  return null;
}

describe('saveAllUnsaved', () => {
  it('saves every dirty card that registered a save, and skips clean ones', async () => {
    const a = vi.fn().mockResolvedValue(null);
    const b = vi.fn().mockResolvedValue(null);
    const { unmount } = render(
      <>
        <Card id="a" dirty save={a} />
        <Card id="b" dirty={false} save={b} />
        <Card id="c" dirty />
      </>,
    );
    expect(unsavedChangeLabels()).toEqual(['a', 'c']);
    expect(await saveAllUnsaved()).toBeNull();
    expect(a).toHaveBeenCalledOnce();
    expect(b).not.toHaveBeenCalled();
    unmount();
    expect(unsavedChangeLabels()).toEqual([]);
  });

  it('stops at the first error and returns it', async () => {
    const later = vi.fn().mockResolvedValue(null);
    const { unmount } = render(
      <>
        <Card id="x" dirty save={() => Promise.resolve('Height is not a number')} />
        <Card id="y" dirty save={later} />
      </>,
    );
    expect(await saveAllUnsaved()).toBe('Height is not a number');
    expect(later).not.toHaveBeenCalled();
    unmount();
  });
});
