import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDirectOwnership, type ManagementInvitation } from '@/hooks/useContactCenter';

export function DirectOwnership({ ticket, item }: { ticket: string; item: ManagementInvitation }) {
  const emailId = useId();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(item.email);
  const { lookup, assign } = useDirectOwnership(ticket, item);
  const account = lookup.data;
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Assign to account
      </Button>
    );
  return (
    <div className="space-y-2 border-t border-border-hairline pt-2">
      {account ? (
        <>
          <p>
            Assign <strong>{item.title}</strong> to <strong>{account.email}</strong>
            {account.username && ' (@' + account.username + ')'}?
          </p>
          {account.email.toLowerCase() !== item.email.toLowerCase() && (
            <p className="font-medium">This email differs from the ticket address.</p>
          )}
          <p className="text-xs text-muted-foreground">
            Email verified. Confirm only if this person represents the listing. They get immediate
            editing access and an automatic notification.
          </p>
        </>
      ) : (
        <label htmlFor={emailId} className="block">
          Account email
          <Input
            id={emailId}
            type="email"
            autoComplete="off"
            value={email}
            disabled={lookup.isPending}
            onChange={(event) => {
              setEmail(event.target.value);
              lookup.reset();
            }}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {account ? (
          <Button
            size="sm"
            disabled={assign.isPending || assign.isSuccess}
            onClick={() => assign.mutate(account)}
          >
            {assign.isPending ? 'Assigning…' : 'Confirm assignment'}
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!email.trim() || lookup.isPending}
            onClick={() => lookup.mutate(email)}
          >
            {lookup.isPending ? 'Checking…' : 'Check account'}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={assign.isPending}
          onClick={() => {
            lookup.reset();
            assign.reset();
            setEmail(item.email);
            setOpen(false);
          }}
        >
          Cancel
        </Button>
      </div>
      {(lookup.error || assign.error) && (
        <p role="alert" className="text-destructive">
          {(lookup.error || assign.error)?.message}
        </p>
      )}
    </div>
  );
}
