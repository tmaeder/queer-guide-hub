import { useTranslation } from 'react-i18next';
import { LogOut } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { performQuickExit, quickExitEnabled } from './perform-quick-exit';

/**
 * The quick-exit button on every public page, for members who turned it on.
 *
 * Opt-in on purpose (the 2026-12-08 privacy plan: protective behaviour that
 * changes what the member sees is one switch, default off). /help no longer
 * shows it to everyone since 2026-11-18; this is where it lives now.
 *
 * Bottom-left, above the phone dock (`--dock-clearance`). Signed-in members do
 * not get the feedback button that sits bottom-right, so nothing else is here.
 * Not bound to Escape: Escape closes dialogs and sheets.
 */
export function QuickExitFloating() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { profile } = useProfile();

  if (!user || !quickExitEnabled(profile?.privacy_settings)) return null;

  return (
    <button
      type="button"
      onClick={performQuickExit}
      data-testid="quick-exit-floating"
      className="fixed bottom-[calc(var(--island-inset)+var(--dock-clearance,0px))] left-[var(--island-inset)] z-[45] inline-flex min-h-11 items-center gap-2 rounded-element bg-foreground px-4 text-13 font-bold text-background shadow-soft"
      // Name starts with the visible text (WCAG 2.5.3 label in name).
      aria-label={`${t('help.quick_exit', 'Quick exit')} — ${t('help.quick_exit_aria', 'Leave this page immediately')}`}
    >
      <LogOut size={16} aria-hidden="true" />
      {t('help.quick_exit', 'Quick exit')}
    </button>
  );
}
