import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { replyMacros } from '@/lib/contactCenter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

export interface StaffReplyTarget {
  source_type: 'email' | 'contact' | 'report';
  source_id: string;
  subject: string | null;
  reply_address: string;
}
export interface StaffReply {
  id: string;
  source_type: string;
  source_id: string;
  sender_id: string;
  recipient: string;
  from_address: string;
  subject: string;
  body: string;
  created_at: string;
  delivery_status: string;
  last_error: string | null;
}
export function StaffReplyHistory({ replies }: { replies: StaffReply[] }) {
  if (!replies.length) return null;
  return (
    <ol aria-label="Reply history" className="mt-4 flex flex-col gap-4 border-l border-border pl-4">
      {replies.map((reply) => (
        <li key={reply.id} className="min-w-0 text-13">
          <p className="break-words font-medium">To: {reply.recipient}</p>
          <p className="text-muted-foreground">
            {new Date(reply.created_at).toLocaleString()} ·{' '}
            {reply.delivery_status === 'accepted' ? 'Sent' : reply.delivery_status}
          </p>
          <p className="mt-2 whitespace-pre-wrap break-words">{reply.body}</p>
          {reply.last_error && (
            <p className="mt-2 text-destructive">Delivery: {reply.last_error}</p>
          )}
        </li>
      ))}
    </ol>
  );
}
interface ReplyDialogProps {
  target: StaffReplyTarget;
  ticketId?: string;
  initialBody?: string;
  onClose: () => void;
  onSaved: () => void;
}
interface ReplyDraft {
  body: string;
  request_id: string;
  locked: boolean;
}
export function StaffReplyDialog(props: ReplyDialogProps) {
  const { user } = useAuth();
  const draftKey = ['staff-reply-draft', user?.id, props.ticketId];
  const draft = useQuery({
    queryKey: draftKey,
    enabled: !!props.ticketId && !!user,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const { data, error } = await untypedRpc<ReplyDraft>('contact_center_draft_get', {
        p_ticket: props.ticketId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
  });
  if (props.ticketId && (draft.isPending || draft.isFetching || draft.isError))
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) props.onClose();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reply to message</DialogTitle>
            <DialogDescription>
              {draft.isError
                ? 'Could not load saved draft. Reload before replying.'
                : 'Loading saved draft…'}
            </DialogDescription>
          </DialogHeader>
          {draft.isError && (
            <Button variant="outline" onClick={() => void draft.refetch()}>
              Retry loading draft
            </Button>
          )}
          <Button variant="outline" onClick={props.onClose}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    );
  return <ReplyComposer {...props} draftKey={draftKey} savedDraft={draft.data ?? null} />;
}
function ReplyComposer({
  target,
  ticketId,
  initialBody = '',
  onClose,
  onSaved,
  draftKey,
  savedDraft,
}: ReplyDialogProps & { draftKey: (string | undefined)[]; savedDraft: ReplyDraft | null }) {
  const client = useQueryClient();
  const [body, setBody] = useState(() =>
    savedDraft
      ? !savedDraft.locked &&
        initialBody &&
        savedDraft.body !== initialBody &&
        savedDraft.body.length + initialBody.length + 2 <= 5000
        ? `${savedDraft.body}\n\n${initialBody}`
        : savedDraft.body
      : initialBody,
  );
  const [requestId, setRequestId] = useState(() => savedDraft?.request_id ?? crypto.randomUUID());
  const [attempted, setAttempted] = useState(savedDraft?.locked ?? false);
  const [sentVersion, setSentVersion] = useState<StaffReply | null>(null);
  const [language, setLanguage] = useState('same');
  const [suggestion, setSuggestion] = useState<{
    text: string;
    summary: string;
    next_steps: string[];
    basedOn: string;
  } | null>(null);
  async function persist(lock = false, id = requestId) {
    if (!ticketId) return;
    const { error } = await untypedRpc('contact_center_draft_save', {
      p_ticket: ticketId,
      p_request: id,
      p_body: body,
      p_lock: lock || attempted,
    });
    if (error) throw new Error(error.message);
  }
  const save = useMutation({
    mutationFn: () => persist(),
    onSuccess: () => toast.success('Draft saved'),
  });
  const send = useMutation({
    mutationFn: async () => {
      let id = requestId;
      if (sentVersion && ticketId) {
        // Only a confirmed, separate follow-up may retire a sent request ID.
        const { error } = await untypedRpc('contact_center_draft_clear', {
          p_ticket: ticketId,
          p_request: requestId,
        });
        if (error) throw new Error(error.message);
        id = crypto.randomUUID();
        setRequestId(id);
        setSentVersion(null);
        setAttempted(false);
      }
      await persist(true, id);
      setAttempted(true);
      const { data, error } = await supabase.functions.invoke('reply-to-staff-message', {
        body: {
          source_type: target.source_type,
          source_id: target.source_id,
          request_id: id,
          body: body.trim(),
        },
      });
      if (error) {
        onSaved();
        let message =
          'Could not confirm delivery. Retry the same reply; editing stays locked to prevent duplicate sends.';
        try {
          const details = await error.context?.json();
          if (typeof details?.error === 'string') message = details.error;
        } catch {
          /* Keep the same request identity on an uncertain outcome. */
        }
        if (ticketId && error.context?.status === 409) {
          const history = await untypedRpc<StaffReply[]>('contact_center_replies', {
            p_ticket: ticketId,
          });
          const previous = history.data?.find((reply) => reply.id === id);
          if (previous && previous.body.trim() !== body.trim()) {
            if (['accepted', 'delivered'].includes(previous.delivery_status)) {
              setSentVersion(previous);
              message = 'A different version was sent. Sending now will send a second email.';
            } else if (['queued', 'processing'].includes(previous.delivery_status)) {
              message = 'A different version is pending. Retry later to check its status.';
            }
          }
        }
        throw new Error(message);
      }
      if (!data?.saved) throw new Error('Reply could not be saved. Retry the same reply.');
      if (ticketId) {
        const cleared = await untypedRpc('contact_center_draft_clear', {
          p_ticket: ticketId,
          p_request: id,
        });
        if (cleared.error)
          toast.error(
            'Reply saved, but draft cleanup failed. Check history before starting another reply.',
          );
        else client.setQueryData(draftKey, null);
      }
      return data as { saved: boolean; sent: boolean };
    },
    onSuccess: (result) => {
      toast.success(result.sent ? 'Reply sent' : 'Reply saved. Delivery pending.');
      onSaved();
      onClose();
    },
  });
  const editAgain = useMutation({
    mutationFn: async () => {
      const nextRequest = crypto.randomUUID();
      const { error } = await untypedRpc('contact_center_draft_reset', {
        p_ticket: ticketId,
        p_request: requestId,
        p_new_request: nextRequest,
      });
      if (error) throw new Error(error.message);
      setRequestId(nextRequest);
      setAttempted(false);
      send.reset();
    },
  });
  const ai = useMutation({
    mutationFn: async (mode: string) => {
      const basedOn = body;
      const { data, error } = await supabase.functions.invoke('contact-center-assist', {
        body: { ticket_id: ticketId, mode, text: basedOn, language },
      });
      if (error) {
        let message = 'AI suggestion unavailable. Your draft was kept.';
        try {
          const detail = await error.context?.json();
          if (typeof detail?.error === 'string') message = detail.error;
        } catch {
          /* Retain fallback. */
        }
        throw new Error(message);
      }
      if (typeof data?.text !== 'string' || !data.text.trim() || data.text.length > 5000)
        throw new Error('AI returned an invalid suggestion. Your draft was kept.');
      return {
        text: data.text,
        summary: String(data.summary ?? ''),
        next_steps: Array.isArray(data.next_steps)
          ? data.next_steps.filter((s: unknown) => typeof s === 'string')
          : [],
        basedOn,
      };
    },
    onSuccess: setSuggestion,
  });
  const busy = send.isPending || save.isPending || editAgain.isPending;
  const close = async () => {
    if (busy) return;
    if (ticketId && (body.trim() || savedDraft)) {
      try {
        await save.mutateAsync();
      } catch {
        return;
      }
    }
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void close();
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Reply to message</DialogTitle>
          <DialogDescription className="break-words">
            To: {target.reply_address}
            <br />
            Re: {target.subject || 'your message'}
          </DialogDescription>
        </DialogHeader>
        <label className="text-13">
          Reply template
          <select
            aria-label="Reply template"
            className="mt-1 h-10 w-full rounded-element border border-input bg-background px-2 text-13"
            defaultValue=""
            disabled={attempted || busy}
            onChange={(event) => {
              const template = replyMacros.find((item) => item.id === event.target.value);
              if (template) {
                const expanded = body ? `${body}\n\n${template.body}` : template.body;
                if (expanded.length <= 5000) setBody(expanded);
                else toast.error('Shorten the reply before adding another template.');
              }
              event.target.value = '';
            }}
          >
            <option value="">Insert template…</option>
            {replyMacros.map((template) => (
              <option
                key={template.id}
                value={template.id}
                disabled={body.length + template.body.length + (body ? 2 : 0) > 5000}
              >
                {template.label}
              </option>
            ))}
          </select>
        </label>
        <Textarea
          aria-label="Reply message"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={5000}
          rows={8}
          disabled={attempted || busy}
          placeholder="Write your reply…"
        />
        <p className="text-xs text-muted-foreground">
          {body.length} / 5,000 characters{ticketId ? ' · Draft saved on Save or Close' : ''}
        </p>
        {sentVersion && (
          <details>
            <summary>Previously sent reply</summary>
            <p className="whitespace-pre-wrap break-words">{sentVersion.body}</p>
          </details>
        )}
        {attempted && !sentVersion && (
          <p className="text-13 text-muted-foreground">
            Reply already attempted. Retry keeps the same request identity and prevents duplicate
            delivery.
          </p>
        )}
        {ticketId && (
          <section
            aria-label="AI reply suggestions"
            className="space-y-2 rounded-element bg-muted p-4"
          >
            <h3 className="text-13 font-semibold">AI writing assistant</h3>
            <p className="text-xs text-muted-foreground">
              Uses customer message, sent replies and linked public records. Review suggestions
              before inserting. Private notes and account details stay out of AI context.
            </p>
            <label className="block text-13">
              Reply language
              <select
                aria-label="Reply language"
                className="ml-2 rounded-element border border-input bg-background px-2 py-1"
                value={language}
                disabled={ai.isPending || attempted}
                onChange={(e) => setLanguage(e.target.value)}
              >
                {[
                  ['same', 'Customer language'],
                  ['en', 'English'],
                  ['de', 'Deutsch'],
                  ['fr', 'Français'],
                  ['it', 'Italiano'],
                  ['es', 'Español'],
                  ['pt', 'Português'],
                  ['nl', 'Nederlands'],
                  ['ja', '日本語'],
                ].map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              {[
                ['draft', 'Suggest reply'],
                ['polish', 'Improve wording'],
                ['shorten', 'Shorten'],
                ['translate', 'Translate'],
              ].map(([mode, label]) => (
                <Button
                  key={mode}
                  size="sm"
                  variant="outline"
                  disabled={ai.isPending || attempted || busy || (mode !== 'draft' && !body.trim())}
                  onClick={() => ai.mutate(mode)}
                >
                  {ai.isPending && ai.variables === mode ? 'Generating…' : label}
                </Button>
              ))}
            </div>
            {ai.isError && (
              <p role="alert" className="text-13 text-destructive">
                {ai.error.message}
              </p>
            )}
            {suggestion && (
              <div className="space-y-2 border-t border-border-hairline pt-4">
                <p className="text-13 text-muted-foreground">{suggestion.summary}</p>
                <p className="whitespace-pre-wrap break-words text-13">{suggestion.text}</p>
                {!!suggestion.next_steps.length && (
                  <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                    {suggestion.next_steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ul>
                )}
                {body !== suggestion.basedOn && (
                  <p className="text-xs text-muted-foreground">
                    Draft changed since generation. Regenerate to use current wording.
                  </p>
                )}
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={attempted || busy || body !== suggestion.basedOn}
                    onClick={() => {
                      setBody(suggestion.text);
                      setSuggestion(null);
                    }}
                  >
                    Use suggestion
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSuggestion(null)}>
                    Dismiss
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}
        {[send.error, save.error, editAgain.error].filter(Boolean).map((error, index) => (
          <p key={index} role="alert" className="text-13 text-destructive">
            {error?.message}
          </p>
        ))}
        <DialogFooter>
          {ticketId && attempted && !sentVersion && send.isError && (
            <Button variant="outline" disabled={busy} onClick={() => editAgain.mutate()}>
              Edit as new reply
            </Button>
          )}
          {ticketId && !attempted && (
            <Button
              variant="outline"
              disabled={busy || (!body.trim() && !savedDraft)}
              onClick={() => save.mutate()}
            >
              Save draft
            </Button>
          )}
          <Button variant="outline" disabled={busy} onClick={() => void close()}>
            {ticketId && (body.trim() || savedDraft) ? 'Save & close' : 'Close'}
          </Button>
          <Button disabled={busy || !body.trim() || ai.isPending} onClick={() => send.mutate()}>
            {send.isPending
              ? 'Sending…'
              : sentVersion
                ? 'Send separate reply'
                : attempted
                  ? 'Retry reply'
                  : 'Send reply'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
