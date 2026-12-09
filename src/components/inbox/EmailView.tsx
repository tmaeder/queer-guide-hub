import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { lazy, Suspense, useState } from 'react';
import { Reply, Trash2, Archive, FileText, Download, Eye } from '@/components/icons';
import { signPrivateImage } from '@/lib/privateImageStorage';
import { useTranslation } from 'react-i18next';
import { sanitizeInboundEmail } from '@/lib/sanitize';
import type { MailboxEmail } from '@/hooks/useMailbox';
import { EmailDeliveryStatus, type EmailDeliveryState } from './EmailDeliveryStatus';

// pdf.js only loads when someone opens a preview.
const PdfPreview = lazy(() => import('./PdfPreview'));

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

  // The inbound worker (workers/travel-inbox) stores allowed files in private R2
  // and sets `path`; older mail and refused files keep metadata only.
  const attachments =
    (email.attachments as Array<{
      filename?: string | null;
      mimeType?: string | null;
      size?: number;
      path?: string;
    }>) || [];
  const someNotStored = attachments.some((att) => !att.path);
  const [downloading, setDownloading] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState<number | null>(null);
  const [downloadFailed, setDownloadFailed] = useState(false);

  // Fresh 5-minute link per click; the CDN answers with Content-Disposition: attachment.
  const download = async (idx: number, path: string) => {
    setDownloading(idx);
    setDownloadFailed(false);
    try {
      window.location.assign(await signPrivateImage('mailbox-attachments', path, 300));
    } catch {
      setDownloadFailed(true);
    } finally {
      setDownloading(null);
    }
  };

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
            {someNotStored && (
              <p className="mb-2 text-xs text-muted-foreground">
                {t('inbox.mail.attachmentsNotStored', {
                  defaultValue:
                    'Files without a download button were not stored, only their names. We keep PDFs, images, calendar invites, text and Office files up to 4 MB.',
                })}
              </p>
            )}
            {downloadFailed && (
              <p role="alert" className="mb-2 text-xs text-destructive">
                {t('inbox.mail.attachmentDownloadFailed', {
                  defaultValue: 'Download failed. Try again.',
                })}
              </p>
            )}
            <div className="space-y-1">
              {attachments.map((att, idx) => {
                const name =
                  att.filename || t('inbox.mail.attachment', { defaultValue: 'Attachment' });
                // Stored files were classified by extension (workers/travel-inbox).
                const previewable = !!att.path && /\.pdf$/i.test(att.filename ?? '');
                const open = previewing === idx;
                return (
                  <div key={idx} className="rounded-element bg-muted p-2">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
                      <p className="flex-1 truncate text-sm">{name}</p>
                      <span className="text-xs text-muted-foreground">
                        {att.size ? `${Math.max(1, Math.round(att.size / 1024))} KB` : ''}
                      </span>
                      {previewable && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={open}
                          onClick={() => setPreviewing(open ? null : idx)}
                          aria-label={t(
                            open ? 'inbox.mail.hidePreview' : 'inbox.mail.showPreview',
                            {
                              defaultValue: open ? 'Hide preview of {{name}}' : 'Preview {{name}}',
                              name,
                            },
                          )}
                        >
                          <Eye className="h-4 w-4" aria-hidden />
                        </Button>
                      )}
                      {att.path && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={downloading !== null}
                          onClick={() => void download(idx, att.path!)}
                          aria-label={t('inbox.mail.downloadAttachment', {
                            defaultValue: 'Download {{name}}',
                            name,
                          })}
                        >
                          <Download className="h-4 w-4" aria-hidden />
                        </Button>
                      )}
                    </div>
                    {open && att.path && (
                      <div className="mt-2">
                        <Suspense
                          fallback={
                            <p className="text-xs text-muted-foreground">
                              {t('inbox.mail.previewLoading', {
                                defaultValue: 'Loading preview…',
                              })}
                            </p>
                          }
                        >
                          <PdfPreview path={att.path} filename={name} />
                        </Suspense>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </Card>
  );
};
