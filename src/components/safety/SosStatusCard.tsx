import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, Clock, Phone, Siren, type LucideIcon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SosStatus, useSosStatus } from '@/hooks/useSosStatus';

type Send = ReturnType<typeof useSosStatus>['send'];

function Line({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <Icon size={20} aria-hidden className="mt-0.5 shrink-0" />
      <span>
        <span className="block font-bold">{title}</span>
        {text && <span className="text-sm">{text}</span>}
      </span>
    </li>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-container bg-muted p-4">
      <h2 className="text-title">{title}</h2>
      {children}
    </section>
  );
}

const Lines = ({ children }: { children: ReactNode }) => (
  <ul className="m-0 flex list-none flex-col gap-4 p-0">{children}</ul>
);

/** "14:34", with the date once it is not from the last hours. */
function useClock() {
  const { i18n } = useTranslation();
  return (iso: string) => {
    const recent = Date.now() - Date.parse(iso) < 20 * 60 * 60 * 1000;
    return new Date(iso).toLocaleString(i18n.language, {
      ...(recent ? {} : { dateStyle: 'short' }),
      timeStyle: 'short',
    });
  };
}

interface Props {
  status: SosStatus;
  sentAt: string;
  /** The person who sent the SOS. */
  name: string;
  mine: boolean;
  saving: boolean;
  send: Send;
}

/** What happened since the SOS was sent, and what this member can answer. */
export function SosStatusCard(props: Props) {
  if (props.status.resolved_at) return <Ended {...props} />;
  if (!props.status.can_act) return null;
  return props.mine ? <SenderCard {...props} /> : <ContactCard {...props} />;
}

function Ended({ status, sentAt, name, mine }: Props) {
  const { t } = useTranslation();
  const clock = useClock();
  const contact = status.spoke_name ?? t('sos.status.someone', 'Someone');
  let spoke = t('sos.status.spokeBy', {
    contact,
    name,
    defaultValue: '{{contact}} spoke with {{name}}',
  });
  if (mine)
    spoke = t('sos.status.spokeYou', { contact, defaultValue: '{{contact}} spoke with you' });
  else if (status.spoke_me)
    spoke = t('sos.status.spokeMe', { name, defaultValue: 'You spoke with {{name}}' });
  return (
    <Card title={t('sos.status.outcome', 'How it ended')}>
      <Lines>
        <Line
          icon={CheckCircle}
          title={spoke}
          text={`${t('sos.status.good', 'All good')}, ${clock(status.resolved_at!)}`}
        />
        <Line icon={Siren} title={t('sos.status.sent', 'SOS sent')} text={clock(sentAt)} />
      </Lines>
    </Card>
  );
}

function SenderCard({ status, saving, send }: Props) {
  const { t, i18n } = useTranslation();
  const clock = useClock();
  const someone = t('sos.status.someone', 'Someone');
  const people = status.people ?? [];
  const taking =
    status.contact_at &&
    t('sos.status.contactYou', {
      contact: status.contact_name ?? someone,
      defaultValue: '{{contact}} is getting in touch with you',
    });
  const answerIt = t('sos.status.answer', 'Please answer the phone.');
  return (
    <div className="flex flex-col gap-4">
      <Card title={t('sos.status.now', 'What is happening')}>
        <Lines>
          {status.ok_at ? (
            <>
              <Line
                icon={CheckCircle}
                title={t('sos.status.youOk', 'You said: I am okay')}
                text={clock(status.ok_at)}
              />
              <Line
                icon={Clock}
                title={t('sos.status.talkOpen', 'Still open: the conversation')}
                text={taking ? `${taking}. ${answerIt}` : answerIt}
              />
            </>
          ) : (
            <>
              <Line
                icon={Siren}
                title={t('sos.status.alerted', {
                  count: people.length,
                  defaultValue: 'People alerted: {{count}}',
                })}
                text={new Intl.ListFormat(i18n.language).format(people.map((p) => p ?? someone))}
              />
              {status.contact_at && (
                <Line
                  icon={Phone}
                  title={taking as string}
                  text={t('sos.status.since', {
                    time: clock(status.contact_at),
                    defaultValue: 'since {{time}}',
                  })}
                />
              )}
            </>
          )}
        </Lines>
      </Card>
      {status.ok_at ? (
        <p className="text-sm">
          {t('sos.status.endsWhen', 'The SOS ends as soon as someone has spoken with you.')}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <Button size="lg" disabled={saving} onClick={() => send('ok')}>
            {t('sos.status.iAmOk', 'I am okay')}
          </Button>
          <p className="text-sm">
            {t(
              'sos.status.iAmOkHint',
              'Someone will then speak with you briefly. Only that ends the SOS.',
            )}
          </p>
        </div>
      )}
    </div>
  );
}

function ContactCard({ status, name, saving, send }: Props) {
  const { t } = useTranslation();
  const clock = useClock();
  const [asking, setAsking] = useState(false);
  const contact = status.contact_name ?? t('sos.status.someone', 'Someone');
  const spoken = (kind: 'talk_ok' | 'talk_help') => {
    send(kind);
    setAsking(false);
  };
  const talkButton = (variant: 'default' | 'outline') => (
    <Button
      size="lg"
      variant={variant}
      className="h-auto min-h-12 w-full whitespace-normal py-2"
      disabled={saving}
      onClick={() => setAsking(true)}
    >
      {t('sos.status.spoke', { name, defaultValue: 'I have spoken with {{name}}' })}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card
        title={
          status.ok_at
            ? t('sos.status.speakTitle', 'Please speak with each other')
            : t('sos.status.who', 'Who is getting in touch?')
        }
      >
        {status.ok_at && (
          <p className="text-sm">
            {t('sos.status.speakBody', {
              name,
              defaultValue: 'The SOS stays open until someone has spoken with {{name}}.',
            })}
          </p>
        )}
        {status.contact_at ? (
          <Lines>
            <Line
              icon={Phone}
              title={
                status.contact_me
                  ? t('sos.status.youTake', {
                      name,
                      defaultValue: 'You are getting in touch with {{name}}',
                    })
                  : t('sos.status.theyTake', {
                      contact,
                      name,
                      defaultValue: '{{contact}} is getting in touch with {{name}}',
                    })
              }
              text={t('sos.status.since', {
                time: clock(status.contact_at),
                defaultValue: 'since {{time}}',
              })}
            />
          </Lines>
        ) : (
          <p>{t('sos.status.nobody', 'Nobody yet.')}</p>
        )}
        {status.contact_me && talkButton('default')}
        {!status.contact_me && (
          <>
            <div className="flex flex-col gap-2">
              <Button
                size="lg"
                className="h-auto min-h-12 w-full whitespace-normal py-2"
                disabled={saving}
                onClick={() => send('take')}
              >
                {t('sos.status.take', { name, defaultValue: 'I will get in touch with {{name}}' })}
              </Button>
              <p className="text-sm">
                {t('sos.status.takeHint', 'The others who were alerted will see your name.')}
              </p>
            </div>
            {talkButton('outline')}
          </>
        )}
      </Card>
      <p className="flex items-start gap-2.5 text-sm">
        <Phone size={18} aria-hidden className="mt-px shrink-0" />
        {t('sos.status.call', 'Calling is best. A text message can be written by someone else.')}
      </p>
      <Dialog open={asking} onOpenChange={setAsking}>
        {/* Focus stays off both answers: neither is the expected one. */}
        <DialogContent
          className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
        >
          <DialogHeader className="gap-2 pr-8 text-start sm:text-start">
            <DialogTitle>
              {t('sos.status.howIs', { name, defaultValue: 'How is {{name}}?' })}
            </DialogTitle>
            <DialogDescription className="text-foreground">
              {t('sos.status.onlyIf', {
                name,
                defaultValue: 'Only confirm this if you have really spoken with {{name}}.',
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button size="lg" disabled={saving} onClick={() => spoken('talk_ok')}>
              <CheckCircle size={18} aria-hidden />
              {t('sos.status.good', 'All good')}
            </Button>
            <p className="text-sm">
              {t(
                'sos.status.goodHint',
                'Ends the SOS. Everyone learns that you two spoke, and the location is deleted.',
              )}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              variant="destructive"
              disabled={saving}
              onClick={() => spoken('talk_help')}
            >
              <Siren size={18} aria-hidden />
              {t('sos.status.help', 'Still needs help')}
            </Button>
            <p className="text-sm">
              {t('sos.status.helpHint', 'The SOS stays open. Everyone is notified again.')}
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
