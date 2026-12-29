import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Siren } from '@/components/icons';
import { useSosContacts } from '@/hooks/useSosContacts';

/** "SOS contact" on one friend's profile: on if an SOS reaches them. */
export function SosContactToggle({ userId, name }: { userId: string; name?: string | null }) {
  const { t } = useTranslation();
  const { loaded, reaches, saving, setContact } = useSosContacts();

  if (!loaded) return null;
  const on = reaches(userId);

  return (
    <Button
      type="button"
      variant={on ? 'default' : 'soft'}
      aria-pressed={on}
      aria-label={t('sos.contacts.toggleLabel', {
        name: name || t('common.unknown', 'Unknown'),
        defaultValue: 'SOS contact: {{name}}',
      })}
      disabled={saving}
      onClick={() => void setContact(userId, !on)}
    >
      <Siren size={16} aria-hidden />
      {t('sos.contacts.toggle', 'SOS contact')}
    </Button>
  );
}
