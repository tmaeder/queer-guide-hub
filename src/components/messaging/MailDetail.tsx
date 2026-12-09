import { useEffect, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useTranslation } from 'react-i18next';
import { Reply, Send, X } from '@/components/icons';
import { useMailbox, type MailboxEmail } from '@/hooks/useMailbox';
import { EmailView } from '@/components/inbox/EmailView';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useMailboxDelivery } from '@/hooks/useMailboxDelivery';
import { useNavigate, useSearchParams } from 'react-router';

/**
 * Self-contained email reader + inline reply, used by the unified inbox rail
 * (MessagingInterface). Loads a single email by id directly so it does not
 * depend on the caller's folder selection, and replies via useMailbox.sendEmail.
 */
export function MailDetail({ emailId }: { emailId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { sendEmail, sending, markRead, moveToFolder, fetchEmailById } = useMailbox();

  const [email, setEmail] = useState<MailboxEmail | null>(null);
  const [loading, setLoading] = useState(true);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const delivery = useMailboxDelivery(email?.id === emailId ? email : null);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with an external fetch keyed by emailId; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setLoading(true);
    setReplyOpen(false);
    setReplyBody('');
    void fetchEmailById(emailId).then((row) => {
      if (!active) return;
      setEmail(row);
      setLoading(false);
      if (row && !row.is_read) void markRead(row.id);
    });
    return () => {
      active = false;
    };
  }, [emailId, fetchEmailById, markRead]);

  const handleSendReply = async () => {
    if (!email) return;
    const saved = await sendEmail({
      to: email.direction === 'outbound' ? email.to_address : email.from_address,
      subject: `Re: ${email.subject.replace(/^Re:\s*/i, '')}`,
      body_text: replyBody,
      in_reply_to_email_id: email.id,
    });
    setReplyBody('');
    setReplyOpen(false);
    if (typeof saved?.email_id === 'string') {
      const next = new URLSearchParams(searchParams);
      next.delete('conversation');
      next.delete('tripmail');
      next.set('email', saved.email_id);
      navigate({ search: next.toString() }, { replace: true });
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <TrackLoader size={24} />
      </div>
    );
  }

  if (!email) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p className="text-muted-foreground">
          {t('inbox.mail.notFound', { defaultValue: 'Email not found.' })}
        </p>
      </div>
    );
  }

  return (
    <ScrollArea className="h-full [&_[data-radix-scroll-area-viewport]>div]:!block">
      <div className="flex flex-col gap-4 p-4">
        <EmailView
          key={email.id}
          email={email}
          delivery={
            delivery.enabled
              ? {
                  status: delivery.data,
                  loading: delivery.isPending,
                  refreshing: delivery.isFetching,
                  error: delivery.isError,
                  onRefresh: () => {
                    void delivery.refetch();
                  },
                }
              : undefined
          }
          onReply={() => setReplyOpen(true)}
          onArchive={(id) => void moveToFolder(id, 'archive')}
          onDelete={(id) => void moveToFolder(id, 'trash')}
        />

        {replyOpen && (
          <div className="flex flex-col gap-4 rounded-container p-4 bg-surface-container">
            <div className="flex items-center justify-between">
              <h3 className="text-15 font-semibold">
                <Reply className="mr-2 inline-block h-4 w-4 align-middle" aria-hidden />
                {t('inbox.mail.replyTo', { defaultValue: 'Reply to' })}{' '}
                {email.direction === 'outbound' ? email.to_address : email.from_address}
              </h3>
              <Button
                variant="ghost"
                size="sm"
                className="p-2"
                onClick={() => setReplyOpen(false)}
                aria-label={t('common.close', { defaultValue: 'Close' })}
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <textarea
              className="min-h-[160px] w-full rounded-element bg-background px-4 py-2 text-base md:text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              placeholder={t('inbox.mail.replyPlaceholder', { defaultValue: 'Write your reply…' })}
              value={replyBody}
              onChange={(e) => setReplyBody(e.target.value)}
              disabled={sending}
            />
            <div className="flex justify-end">
              <Button onClick={handleSendReply} disabled={sending || !replyBody.trim()}>
                {sending ? (
                  <TrackLoader size={16} className="mr-2" />
                ) : (
                  <Send className="mr-2 h-4 w-4" aria-hidden />
                )}
                {t('inbox.mail.send', { defaultValue: 'Send' })}
              </Button>
            </div>
          </div>
        )}
      </div>
    </ScrollArea>
  );
}
