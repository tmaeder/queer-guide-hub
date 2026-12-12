import { useState } from 'react';
import { replyMacros } from '@/lib/contactCenter';
import { useMutation } from '@tanstack/react-query';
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
export function StaffReplyDialog({
  target,
  onClose,
  onSaved,
}: {
  target: StaffReplyTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [body, setBody] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const [attempted, setAttempted] = useState(false);
  const send = useMutation({
    mutationFn: async () => {
      setAttempted(true);
      const { data, error } = await supabase.functions.invoke('reply-to-staff-message', {
        body: {
          source_type: target.source_type,
          source_id: target.source_id,
          request_id: requestId,
          body: body.trim(),
        },
      });
      if (error) {
        onSaved();
        let message = 'Could not confirm reply delivery. Retry the same reply or check Sent.';
        try {
          const details = await error.context?.json();
          if (typeof details?.error === 'string') message = details.error;
        } catch {
          /* Keep the draft and request identity when the response is unavailable. */
        }
        throw new Error(message);
      }
      if (!data?.saved) throw new Error('Reply could not be saved. Retry the same reply.');
      return data as { saved: boolean; sent: boolean };
    },
    onSuccess: (result) => {
      toast.success(result.sent ? 'Reply sent' : 'Reply saved. Delivery pending.');
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !send.isPending) onClose();
      }}
    >
      <DialogContent>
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
            disabled={attempted}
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
          rows={7}
          disabled={attempted}
          placeholder="Write your reply…"
        />
        {send.isError && (
          <p role="alert" className="text-13 text-destructive">
            {send.error.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={send.isPending} onClick={onClose}>
            Close
          </Button>
          <Button disabled={send.isPending || !body.trim()} onClick={() => send.mutate()}>
            {send.isPending ? 'Sending…' : attempted ? 'Retry reply' : 'Send reply'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
