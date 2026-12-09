import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Reply, Trash2, Archive, FileText } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { sanitizeInboundEmail } from '@/lib/sanitize';
import type { MailboxEmail } from '@/hooks/useMailbox';
import { EmailDeliveryStatus, type EmailDeliveryState } from './EmailDeliveryStatus';

interface EmailViewProps {
  email: MailboxEmail;
  onReply?: (email: MailboxEmail) => void;
  onDelete?: (id: string) => void;
  onArchive?: (id: string) => void;
  delivery?: EmailDeliveryState;
}

export const EmailView = ({ email, onReply, onDelete, onArchive, delivery }: EmailViewProps) => {
  const { t, i18n } = useTranslation();
  const sent = new Date(email.email_date);
  const sanitizedHtml = email.body_html ? sanitizeInboundEmail(email.body_html) : null;

  // The inbound worker (workers/travel-inbox) keeps attachment metadata only,
  // never the file, so there is nothing to download.
  const attachments =
    (email.attachments as Array<{ filename?: string | null; size?: number }>) || [];

  return (
    <Card className="overflow-hidden">
      <div className="p-4 pb-4 sm:p-6 sm:pb-4">
        <h2 className="mb-2 break-words font-sans text-base font-bold">{email.subject}</h2>
        <div className="flex justify-between items-start flex-wrap gap-2">
          <div className="min-w-0 break-words">
            <p className="text-sm font-semibold">{email.from_name || email.from_address}</p>
            {email.from_name && (
              <span className="text-xs text-muted-foreground">&lt;{email.from_address}&gt;</span>
            )}
            <span className="block text-xs text-muted-foreground">
              {t('inbox.mail.to', { defaultValue: 'To: {{address}}', address: email.to_address })}
            </span>
          </div>
          {!Number.isNaN(sent.getTime()) && (
            <time dateTime={email.email_date} className="text-xs text-muted-foreground">
              {new Intl.DateTimeFormat(i18n?.language, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(sent)}
            </time>
          )}
        </div>
        {delivery && email.direction === 'outbound' && email.status !== 'draft' && (
          <EmailDeliveryStatus {...delivery} />
        )}
      </div>

      <div className="flex flex-wrap gap-2 px-4 pb-4 sm:px-6">
        {onReply && (
          <Button variant="outline" size="sm" onClick={() => onReply(email)}>
            <Reply className="mr-1 h-4 w-4" aria-hidden />{' '}
            {t('inbox.mail.reply', { defaultValue: 'Reply' })}
          </Button>
        )}
        {onArchive && (
          <Button variant="outline" size="sm" onClick={() => onArchive(email.id)}>
            <Archive className="mr-1 h-4 w-4" aria-hidden />{' '}
            {t('inbox.action.archive', { defaultValue: 'Archive' })}
          </Button>
        )}
        {onDelete && (
          <Button variant="outline" size="sm" onClick={() => onDelete(email.id)}>
            <Trash2 className="mr-1 h-4 w-4" aria-hidden />{' '}
            {t('common.delete', { defaultValue: 'Delete' })}
          </Button>
        )}
      </div>

      <hr className="border-border" />

      <div className="p-4 sm:p-6">
        {sanitizedHtml ? (
          // Newsletters set fixed-width tables; they scroll here instead of
          // widening the reading pane.
          <div
            className="prose prose-sm max-w-none overflow-x-auto break-words dark:prose-invert"
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        ) : (
          <p className="text-sm whitespace-pre-wrap">
            {email.body_text || t('inbox.mail.noContent', { defaultValue: '(No content)' })}
          </p>
        )}
      </div>

      {attachments.length > 0 && (
        <>
          <hr className="border-border" />
          <div className="p-4 sm:p-6">
            <p className="mb-2 text-sm font-medium">
              {t('inbox.mail.attachments', {
                defaultValue: 'Attachments ({{count}})',
                count: attachments.length,
              })}
            </p>
            <p className="mb-2 text-xs text-muted-foreground">
              {t('inbox.mail.attachmentsNotStored', {
                defaultValue:
                  'Attachments are not stored, only their names. Ask the sender to share the files another way.',
              })}
            </p>
            <div className="space-y-1">
              {attachments.map((att, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-element bg-muted p-2">
                  <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
                  <p className="flex-1 truncate text-sm">
                    {att.filename || t('inbox.mail.attachment', { defaultValue: 'Attachment' })}
                  </p>
                  <span className="text-xs text-muted-foreground">
                    {att.size ? `${Math.max(1, Math.round(att.size / 1024))} KB` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </Card>
  );
};
