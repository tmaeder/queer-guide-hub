import { useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { SaveBarCtx, type SaveBarEntry } from './saveBarContext';

/**
 * One Save bar for a settings section made of several editors. Each editor
 * registers what it has changed (`useSaveBarPart`); the bar lists those parts
 * and saves them in page order with one button.
 */
export function SaveBarProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Array<[string, SaveBarEntry]>>([]);
  const set = useCallback((id: string, entry: SaveBarEntry | null) => {
    setEntries((prev) => {
      const at = prev.findIndex(([k]) => k === id);
      if (!entry) return at < 0 ? prev : prev.filter(([k]) => k !== id);
      if (at < 0) return [...prev, [id, entry]];
      const next = [...prev];
      next[at] = [id, entry];
      return next;
    });
  }, []);
  const value = useMemo(() => ({ set, entries }), [set, entries]);
  return <SaveBarCtx.Provider value={value}>{children}</SaveBarCtx.Provider>;
}

export function SaveBar() {
  const { t } = useTranslation();
  const ctx = useContext(SaveBarCtx);
  const [state, setState] = useState<
    { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; message: string } | null
  >(null);
  const dirty = (ctx?.entries ?? []).filter(([, e]) => e.dirty);
  if (!dirty.length && !state) return null;

  const save = async () => {
    setState({ kind: 'saving' });
    for (const [, entry] of dirty) {
      const error = await entry.save();
      if (error) {
        setState({ kind: 'error', message: error });
        return;
      }
    }
    setState({ kind: 'saved' });
  };

  const message =
    state?.kind === 'saving'
      ? t('common.saving', 'Saving…')
      : state?.kind === 'error'
        ? state.message
        : dirty.length
          ? t('settings.saveBar.unsaved', {
              defaultValue: 'Unsaved changes: {{parts}}',
              parts: dirty.map(([, e]) => e.label).join(', '),
            })
          : t('settings.saveBar.saved', 'Saved.');

  // Stays in reach on a long page. The right padding keeps the button clear of
  // the floating + button.
  return (
    <div className="sticky bottom-[var(--settings-sticky-bottom,6rem)] z-10 flex flex-wrap items-center justify-between gap-4 rounded-container bg-card py-4 pl-6 pr-20 shadow-soft-lg md:bottom-[var(--settings-sticky-bottom,1rem)]">
      <p role={state?.kind === 'error' ? 'alert' : 'status'} className="text-sm font-bold">
        {message}
      </p>
      {dirty.length > 0 && (
        <Button type="button" onClick={() => void save()} disabled={state?.kind === 'saving'}>
          {state?.kind === 'saving'
            ? t('common.saving', 'Saving…')
            : t('settings.saveBar.save', 'Save changes')}
        </Button>
      )}
    </div>
  );
}
