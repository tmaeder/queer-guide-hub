import { useEffect } from 'react';

/**
 * Cards on /settings that hold an unsaved draft behind their own Save button.
 *
 * The profile form autosaves and is flushed by `ProfileEditor`'s `savePending`;
 * every other card (dating, intimate profile, body, travel, email) keeps its
 * draft in local state, so switching section used to throw it away. A card
 * registers here while it is dirty; `Settings.tsx` asks before leaving, and the
 * browser warns on reload or close.
 */
const dirty = new Map<string, string>();

/** Labels of the cards that have unsaved changes right now, in registration order. */
export function unsavedChangeLabels(): string[] {
  return [...dirty.values()];
}

export function useUnsavedChanges(id: string, label: string, isDirty: boolean): void {
  useEffect(() => {
    if (!isDirty) return;
    dirty.set(id, label);
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      dirty.delete(id);
      window.removeEventListener('beforeunload', warn);
    };
  }, [id, label, isDirty]);
}
