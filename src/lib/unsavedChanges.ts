import { useEffect, useRef } from 'react';

/**
 * Cards on /settings that hold an unsaved draft behind their own Save button.
 *
 * The profile form autosaves and is flushed by `ProfileEditor`'s `savePending`;
 * every other card (dating, intimate profile, body, travel, email) keeps its
 * draft in local state, so switching section used to throw it away. A card
 * registers here while it is dirty; `Settings.tsx` asks before leaving, and the
 * browser warns on reload or close.
 *
 * A card may also register its save. The onboarding wizard has no Save buttons
 * of its own, so Continue calls `saveAllUnsaved` instead of discarding drafts.
 */
type Save = () => Promise<string | null>;
const dirty = new Map<string, { label: string; save?: () => Promise<string | null> }>();

/** Labels of the cards that have unsaved changes right now, in registration order. */
export function unsavedChangeLabels(): string[] {
  return [...dirty.values()].map((e) => e.label);
}

/** Saves every dirty card that registered a save, in order. Resolves to the first error, or null. */
export async function saveAllUnsaved(): Promise<string | null> {
  for (const { save } of [...dirty.values()]) {
    const error = save ? await save() : null;
    if (error) return error;
  }
  return null;
}

export function useUnsavedChanges(id: string, label: string, isDirty: boolean, save?: Save): void {
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  const hasSave = !!save;
  useEffect(() => {
    if (!isDirty) return;
    dirty.set(id, { label, save: hasSave ? () => saveRef.current!() : undefined });
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      dirty.delete(id);
      window.removeEventListener('beforeunload', warn);
    };
  }, [id, label, isDirty, hasSave]);
}
