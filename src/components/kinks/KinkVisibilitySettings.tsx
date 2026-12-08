import { useMyIntimateProfile } from '@/hooks/useIntimateProfile';
import { CheckSquare } from '@/components/icons';
import { KinkVisibilityStep } from '@/components/kinks/KinkVisibilityStep';
import { useTranslation } from 'react-i18next';

/** Checklist visibility on Privacy & visibility. Only for members with an active intimate profile. */
export function KinkVisibilitySettings() {
  const { t } = useTranslation();
  const { data: me } = useMyIntimateProfile();
  if (!me?.opted_in_at) return null;
  return (
    <section
      aria-labelledby="kink-visibility-heading"
      className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft"
    >
      <h3 id="kink-visibility-heading" className="flex items-center gap-2.5 font-semibold">
        <CheckSquare size={18} aria-hidden className="shrink-0 text-muted-foreground" />
        {t('settings.kinkVisibility.title', { defaultValue: 'Interests & boundaries checklist' })}
      </h3>
      <KinkVisibilityStep />
    </section>
  );
}
