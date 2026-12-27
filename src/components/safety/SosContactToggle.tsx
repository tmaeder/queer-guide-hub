import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Siren } from '@/components/icons';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useSosContacts } from '@/hooks/useSosContacts';

/**
 * "SOS contact" on one person. While the SOS still goes to all friends, picking
 * the first person narrows it to them alone, so that step is confirmed.
 */
export function SosContactToggle({
  userId,
  name,
  size = 'sm',
}: {
  userId: string;
  name?: string | null;
  size?: 'sm' | 'default';
}) {
  const { t } = useTranslation();
  const { audience, contactIds, saving, setContact } = useSosContacts();
  const [confirming, setConfirming] = useState(false);

  if (!audience) return null;
  const on = audience === 'chosen' && contactIds.includes(userId);
  const person = name || t('common.unknown', 'Unknown');

  return (
    <>
      <Button
        type="button"
        variant={on ? 'default' : 'soft'}
        size={size}
        aria-pressed={on}
        aria-label={t('sos.contacts.toggleLabel', {
          name: person,
          defaultValue: 'SOS contact: {{name}}',
        })}
        disabled={saving}
        onClick={() => (audience === 'all' ? setConfirming(true) : setContact(userId, !on))}
      >
        <Siren size={16} aria-hidden />
        {t('sos.contacts.toggle', 'SOS contact')}
      </Button>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('sos.contacts.narrowTitle', 'Alert only chosen people?')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('sos.contacts.narrowBody', {
                name: person,
                defaultValue:
                  'Your SOS now goes to all your friends. If you choose {{name}}, it goes only to the people you choose. {{name}} will be told.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('sos.contacts.keepAll', 'Keep alerting all friends')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => setContact(userId, true)}>
              {t('sos.contacts.narrowConfirm', 'Only chosen people')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
