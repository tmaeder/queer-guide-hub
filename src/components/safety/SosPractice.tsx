import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, MapPin, Siren } from '@/components/icons';
import { SOS_ROUND, SOS_ROUND_ALARM } from '@/components/safety/sosRound';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useProfile } from '@/hooks/useProfile';
import { cn } from '@/lib/utils';

type Step = 'tap' | 'confirm' | 'done';

/** The steps of a real SOS. Has no way to send one: it never touches useSOS. */
function PracticeSteps({ confirmText, onClose }: { confirmText: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { profile } = useProfile();
  const [step, setStep] = useState<Step>('tap');
  const heading = useRef<HTMLHeadingElement>(null);

  // Each step replaces the button that was pressed, so focus moves to what is new.
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  const name = profile?.display_name || t('common.unknown', 'Unknown');
  const title = {
    tap: t('sos.practice.tapTitle', 'Tap SOS'),
    confirm: t('sos.confirmTitle'),
    done: t('sos.practice.doneTitle', 'Done. Nobody was alerted.'),
  }[step];
  const text = {
    tap: t('sos.practice.tapBody', 'In a real case, this button is at the top of the Hub menu.'),
    confirm: confirmText,
    done: t('sos.practice.doneBody', 'With a real SOS, your contacts see this:'),
  }[step];

  return (
    <>
      <DialogHeader className="gap-2 pr-8 text-start sm:text-start">
        <p className="self-start rounded-badge bg-foreground px-2 py-1 text-xs font-bold text-background">
          {t('sos.practice.badge', 'Practice. Nothing is sent.')}
        </p>
        <DialogTitle ref={heading} tabIndex={-1} className="leading-tight outline-none">
          {title}
        </DialogTitle>
        <DialogDescription className="text-foreground">{text}</DialogDescription>
      </DialogHeader>

      {step === 'tap' && (
        <div className="flex justify-center rounded-container bg-muted p-6">
          <button
            type="button"
            onClick={() => setStep('confirm')}
            className={cn(SOS_ROUND, SOS_ROUND_ALARM)}
          >
            {t('sos.button', 'SOS')}
          </button>
        </div>
      )}

      {step === 'confirm' && (
        <>
          <p className="text-sm">
            {t(
              'sos.notEmergency',
              'SOS does not call the police or an ambulance. In immediate danger, call the emergency number first.',
            )}
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button variant="destructive" onClick={() => setStep('done')}>
              <Siren size={16} aria-hidden />
              {t('sos.send')}
            </Button>
          </DialogFooter>
        </>
      )}

      {step === 'done' && (
        <>
          <dl className="m-0 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <dt className="text-xs text-muted-foreground">
                {t('sos.practice.onPhone', 'On their phone')}
              </dt>
              <dd className="m-0 flex items-start gap-2.5 rounded-container bg-muted p-4 text-sm">
                <Bell size={18} aria-hidden className="mt-px shrink-0" />
                <span>
                  <span className="block font-bold">
                    {t('sos.alert.pageTitle', 'Urgent message')}
                  </span>
                  {t('sos.practice.pushBody', 'Someone needs you. Open now.')}
                </span>
              </dd>
            </div>
            <div className="flex flex-col gap-1.5">
              <dt className="text-xs text-muted-foreground">
                {t('sos.practice.opened', 'When they open it')}
              </dt>
              <dd className="m-0 flex flex-col gap-2 rounded-container bg-muted p-4 text-sm">
                <span className="font-bold">
                  {t('sos.alert.needsHelp', { name, defaultValue: '{{name}} needs help' })}
                </span>
                <span className="flex items-start gap-2.5">
                  <MapPin size={18} aria-hidden className="mt-px shrink-0" />
                  {t('sos.practice.location', 'Where you were when you sent it, if it was shared')}
                </span>
              </dd>
            </div>
          </dl>
          <p className="text-sm">
            {t(
              'sos.practice.locationHint',
              'With a real SOS, your device may ask for your location. Allow it, so your contacts can find you.',
            )}
          </p>
          <p className="text-sm">
            {t(
              'sos.quick.end',
              'Once you are safe, tap “I am okay”. The SOS ends when someone has spoken with you.',
            )}
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setStep('tap')}>
              {t('sos.practice.again', 'Practice again')}
            </Button>
            <Button onClick={onClose}>{t('sos.practice.finish', 'Done')}</Button>
          </DialogFooter>
        </>
      )}
    </>
  );
}

/** "Practice SOS": walks through a real SOS without sending anything. */
export function SosPractice({ confirmText }: { confirmText: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">{t('sos.practice.button', 'Practice SOS')}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto">
        <PracticeSteps confirmText={confirmText} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
