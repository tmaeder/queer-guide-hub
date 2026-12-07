import { Link } from 'react-router';
import { ShieldAlert, ShieldCheck } from '@/components/icons';

interface Evidence {
  message_id?: string;
  sender_id?: string;
  conversation_id?: string;
  sent_at?: string;
  message_type?: string;
  deleted?: boolean;
  text?: string | null;
  verified?: boolean;
  verification?: 'franking' | 'server_plaintext' | 'unverified' | 'none';
  /** Earlier messages the reporter chose to include, oldest first. */
  context?: Evidence[];
}

const SHORT: Record<NonNullable<Evidence['verification']>, string> = {
  franking: 'verified',
  server_plaintext: 'verified (pre-encryption)',
  unverified: 'NOT verified',
  none: 'no text',
};

const LABEL: Record<NonNullable<Evidence['verification']>, string> = {
  franking: 'Verified: the reporter’s text matches what the sender committed to when sending.',
  server_plaintext: 'Verified: sent before encryption, the server holds this text.',
  unverified:
    'Not verified: the text did not match the sender’s commitment. Treat it as the reporter’s claim.',
  none: 'No text shared. The conversation is encrypted, so only the sender and timestamp are known.',
};

/**
 * A reported chat message. Moderators cannot read encrypted conversations; this
 * is the one message the reporter chose to share (report_message).
 */
export function MessageReportEvidence({ evidence }: { evidence: Evidence }) {
  const ok = !!evidence.verified;
  const Icon = ok ? ShieldCheck : ShieldAlert;
  return (
    <div className="space-y-2 px-4 pt-4 md:px-6">
      {evidence.context?.length ? (
        <div className="space-y-1">
          <p className="text-2xs uppercase tracking-wide text-muted-foreground">
            Earlier messages, shared by the reporter
          </p>
          <ol className="space-y-1">
            {evidence.context.map((c) => (
              <li
                key={c.message_id ?? c.sent_at}
                className="rounded-element bg-muted/60 px-4 py-2 text-sm"
              >
                <p className="whitespace-pre-wrap break-words">{c.text ?? '—'}</p>
                <p className="text-xs text-muted-foreground">
                  {c.sender_id === evidence.sender_id ? 'Reported member' : 'Reporter'} ·{' '}
                  {c.sent_at ? new Date(c.sent_at).toLocaleString() : '—'} ·{' '}
                  {SHORT[c.verification ?? 'none']}
                </p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <p className="text-2xs uppercase tracking-wide text-muted-foreground">Reported message</p>
      {evidence.text ? (
        <blockquote className="whitespace-pre-wrap break-words rounded-element bg-muted px-4 py-2 text-sm">
          {evidence.text}
        </blockquote>
      ) : null}
      <p className="flex items-start gap-2 text-13">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{LABEL[evidence.verification ?? 'none']}</span>
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-13">
        <dt className="text-muted-foreground">Sender</dt>
        <dd>
          {evidence.sender_id ? (
            <Link to={`/user/${evidence.sender_id}`} className="underline">
              {evidence.sender_id}
            </Link>
          ) : (
            '—'
          )}
        </dd>
        <dt className="text-muted-foreground">Sent</dt>
        <dd>{evidence.sent_at ? new Date(evidence.sent_at).toLocaleString() : '—'}</dd>
        <dt className="text-muted-foreground">Type</dt>
        <dd>
          {evidence.message_type ?? 'text'}
          {evidence.deleted ? ' (since deleted by the sender)' : ''}
        </dd>
      </dl>
    </div>
  );
}
