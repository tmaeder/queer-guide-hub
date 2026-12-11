import { createContext, useContext, useEffect, useRef } from 'react';

/** Saves one part; resolves to an error message, or null when it saved. */
export type SaveFn = () => Promise<string | null>;

export interface SaveBarEntry {
  label: string;
  dirty: boolean;
  save: SaveFn;
}

export interface SaveBarContext {
  set: (id: string, entry: SaveBarEntry | null) => void;
  entries: Array<[string, SaveBarEntry]>;
}

export const SaveBarCtx = createContext<SaveBarContext | null>(null);

/** Register one editor's unsaved state and its save with the section's bar. */
export function useSaveBarPart(id: string, label: string, dirty: boolean, save: SaveFn) {
  const ctx = useContext(SaveBarCtx);
  if (!ctx) throw new Error('useSaveBarPart needs a SaveBarProvider');
  const { set } = ctx;
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    set(id, { label, dirty, save: () => saveRef.current() });
  }, [set, id, label, dirty]);
  useEffect(() => () => set(id, null), [set, id]);
}
