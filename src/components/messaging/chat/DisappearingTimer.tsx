import { useTranslation } from 'react-i18next';
import { Timer } from '@/components/icons';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useToast } from '@/hooks/use-toast';
import { useSetMessageTtl } from '@/hooks/useDisappearingMessages';
import { MESSAGE_TTL_OPTIONS, ttlLabelKey, ttlShort } from '@/lib/messaging/disappearing';

interface Props {
  conversationId: string;
  ttl: number | null | undefined;
  /** Group threads: only admins change the timer. */
  canChange: boolean;
}

/** Header control for the conversation's disappearing-message timer. */
export function DisappearingTimer({ conversationId, ttl, canChange }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { setTtl, saving } = useSetMessageTtl(conversationId);
  const current = ttl ?? null;
  const label = t(ttlLabelKey(current).key, { defaultValue: ttlLabelKey(current).defaultValue });
  const title = current
    ? t('chat.disappearing.on', {
        defaultValue: 'Disappearing messages: {{duration}}',
        duration: label,
      })
    : t('chat.disappearing.title', { defaultValue: 'Disappearing messages' });

  const choose = async (value: string) => {
    const next = value === 'off' ? null : Number(value);
    if (next === current) return;
    try {
      await setTtl(next);
    } catch {
      toast({
        title: t('chat.disappearing.failed', {
          defaultValue: 'Could not change the message timer',
        }),
        variant: 'destructive',
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={current ? 'accent' : 'ghost'}
          size="sm"
          className="rounded-element gap-1 px-2"
          style={{ height: 36, minWidth: 36 }}
          aria-label={title}
          title={title}
          disabled={saving}
        >
          <Timer size={16} />
          {current && <span className="text-13">{ttlShort(current)}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          {t('chat.disappearing.title', { defaultValue: 'Disappearing messages' })}
        </DropdownMenuLabel>
        <p className="px-2 pb-2 text-13 text-muted-foreground">
          {canChange
            ? t('chat.disappearing.help', {
                defaultValue:
                  'New messages are deleted for everyone after this time. Messages already sent keep their timer.',
              })
            : t('chat.disappearing.adminOnly', {
                defaultValue: 'Only group admins can change this.',
              })}
        </p>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={current ? String(current) : 'off'}
          onValueChange={(v) => void choose(v)}
        >
          {(['off', ...MESSAGE_TTL_OPTIONS] as const).map((opt) => {
            const seconds = opt === 'off' ? null : opt;
            const l = ttlLabelKey(seconds);
            return (
              <DropdownMenuRadioItem key={String(opt)} value={String(opt)} disabled={!canChange}>
                {t(l.key, { defaultValue: l.defaultValue })}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
