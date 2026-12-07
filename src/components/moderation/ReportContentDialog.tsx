import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useReportContent, type ReportableContentType } from '@/hooks/useReportContent';
import { useUserRelationships } from '@/hooks/useUserRelationships';

// Reason set mirrors com.atproto.moderation.defs#reason* so a report can be
// forwarded to Bluesky (createReport) without remapping. Text stays human-readable.
const REASONS = [
  'Spam or scam', // reasonSpam
  'Harassment or hate', // reasonRude
  'Sexual or explicit content', // reasonSexual
  'Impersonation or misleading', // reasonMisleading
  'Violence, threats or illegal', // reasonViolation
  'Other', // reasonOther
] as const;

interface ReportContentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contentType: ReportableContentType;
  contentId: string;
  /** Author of the content — enables the optional "also block" action. */
  targetUserId?: string | null;
  /**
   * Messages only: the decrypted text this report shares with moderators (they
   * cannot read the encrypted conversation) and its franking key.
   */
  evidence?: { content: string; frankingKey?: string };
  /**
   * Messages only: up to 5 earlier messages the reporter may choose to include
   * (off by default), shown before sending.
   */
  contextMessages?: { id: string; name: string; content: string; frankingKey?: string }[];
}

/**
 * Report-and-hide: files a report into the moderation queue and, optionally,
 * blocks the author (which now hides their content everywhere via the
 * is_blocked-aware RLS + matching engine).
 */
export function ReportContentDialog({
  open,
  onOpenChange,
  contentType,
  contentId,
  targetUserId,
  evidence,
  contextMessages,
}: ReportContentDialogProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const report = useReportContent();
  const { blockUser } = useUserRelationships();
  const [reason, setReason] = useState<string>('');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [withContext, setWithContext] = useState(false);
  const context = (contextMessages ?? []).slice(-5);

  const reset = () => {
    setReason('');
    setDetails('');
    setAlsoBlock(false);
    setWithContext(false);
  };

  const submit = async () => {
    if (!reason) return;
    try {
      await report.mutateAsync({
        contentType,
        contentId,
        reason,
        details,
        evidence:
          evidence && withContext && context.length
            ? {
                ...evidence,
                context: context.map((c) => ({
                  messageId: c.id,
                  content: c.content,
                  frankingKey: c.frankingKey,
                })),
              }
            : evidence,
      });
      if (alsoBlock && targetUserId) {
        await blockUser(targetUserId);
      }
      toast({
        title: t('report.sent', 'Report sent'),
        description: alsoBlock
          ? t(
              'report.sentBlocked',
              'Thanks — our team will review it, and you won’t see this person anymore.',
            )
          : t('report.sentDesc', 'Thanks — our moderation team will review it.'),
      });
      reset();
      onOpenChange(false);
    } catch (e) {
      toast({
        title: t('common.error', 'Error'),
        description:
          e instanceof Error ? e.message : t('report.failed', 'Could not send the report.'),
        variant: 'destructive',
      });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('report.title', 'Report content')}</DialogTitle>
          <DialogDescription>
            {t(
              'report.description',
              'Tell us what’s wrong. Reports are private and reviewed by our team.',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {contentType === 'message' && (
            <div className="flex flex-col gap-2">
              {evidence?.content ? (
                <blockquote className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-element bg-muted px-4 py-2 text-sm">
                  {evidence.content}
                </blockquote>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {withContext
                  ? t('report.messageShareContext', {
                      defaultValue:
                        'This conversation is end-to-end encrypted. Your report shares this message and the {{count}} before it with our moderators, nothing else.',
                      count: context.length,
                    })
                  : t(
                      'report.messageShare',
                      'This conversation is end-to-end encrypted. Your report shares this one message with our moderators, nothing else from the conversation.',
                    )}
              </p>
              {evidence && context.length > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={withContext}
                    onCheckedChange={(v) => setWithContext(Boolean(v))}
                  />
                  {t('report.includeContext', {
                    defaultValue: 'Include the {{count}} messages before this one',
                    count: context.length,
                  })}
                </label>
              )}
              {withContext && (
                <ol
                  aria-label={t('report.contextList', 'Messages included for context')}
                  className="max-h-40 overflow-y-auto rounded-element bg-muted px-4 py-2 text-sm"
                >
                  {context.map((c) => (
                    <li key={c.id} className="whitespace-pre-wrap break-words py-0.5">
                      <span className="font-medium">{c.name}: </span>
                      {c.content}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label>{t('report.reasonLabel', 'Reason')}</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger>
                <SelectValue placeholder={t('report.reasonPlaceholder', 'Choose a reason')} />
              </SelectTrigger>
              <SelectContent>
                {REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="report-details">{t('report.detailsLabel', 'Details (optional)')}</Label>
            <Textarea
              id="report-details"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={1000}
              placeholder={t('report.detailsPlaceholder', 'Add anything that helps us understand.')}
            />
          </div>

          {targetUserId && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={alsoBlock} onCheckedChange={(v) => setAlsoBlock(Boolean(v))} />
              {t('report.alsoBlock', 'Also block this person')}
            </label>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={report.isPending}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={submit} disabled={!reason || report.isPending}>
            {report.isPending ? t('report.sending', 'Sending…') : t('report.submit', 'Send report')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
