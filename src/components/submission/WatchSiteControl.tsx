/**
 * WatchSiteControl — shown after a URL scan on /submit. Registers the scanned
 * page as a watched site so new content is auto-imported on change.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Check, Eye } from '@/components/icons';
import { useToast } from '@/hooks/use-toast';
import { useWatchedUrls } from '@/hooks/useWatchedUrls';

const FREQUENCIES: Array<{ value: string; labelKey: string }> = [
  { value: '360', labelKey: 'submission.watch.sixHours' },
  { value: '1440', labelKey: 'submission.watch.daily' },
  { value: '10080', labelKey: 'submission.watch.weekly' },
];

export function WatchSiteControl({ url }: { url: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { watches, addWatch } = useWatchedUrls();
  const [frequency, setFrequency] = useState('1440');

  const already = watches.some((w) => w.url === url);

  if (already) {
    return (
      <div className="flex items-center gap-2 rounded-element p-4 text-sm text-muted-foreground bg-surface-container">
        <Check size={16} className="shrink-0" />
        {t('submission.watch.already')}
      </div>
    );
  }

  const onWatch = async () => {
    try {
      await addWatch.mutateAsync({ url, frequency_minutes: Number(frequency) });
      toast({
        title: t('submission.watch.startedTitle'),
        description: t('submission.watch.startedBody'),
      });
    } catch {
      toast({
        title: t('submission.watch.failedTitle'),
        description: t('contribute.common.tryAgain'),
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-element p-4 bg-surface-container">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Eye size={16} className="shrink-0" />
        {t('submission.watch.title')}
      </div>
      <p className="text-xs text-muted-foreground">{t('submission.watch.body')}</p>
      <div className="flex items-center gap-2">
        <Select value={frequency} onValueChange={setFrequency}>
          <SelectTrigger className="h-9 w-40 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FREQUENCIES.map((f) => (
              <SelectItem key={f.value} value={f.value}>
                {t(f.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="outline" onClick={onWatch} disabled={addWatch.isPending}>
          {addWatch.isPending ? t('submission.watch.saving') : t('submission.watch.cta')}
        </Button>
      </div>
    </div>
  );
}
