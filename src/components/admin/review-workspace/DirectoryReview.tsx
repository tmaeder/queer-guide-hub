import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { untypedRpc } from '@/integrations/supabase/untyped';

type Review = {
  kind: 'venue' | 'organization' | 'spot';
  entity_id: string;
  name: string;
  evidence: { basis?: string; source?: string; quote?: string };
};

export function DirectoryReview() {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState('');
  const [action, setAction] = useState('venue');
  const [reason, setReason] = useState('');
  const [digits, setDigits] = useState('2');
  const [busy, setBusy] = useState(false);
  const queue = useQuery({
    queryKey: ['admin', 'directory-evidence'],
    enabled: open,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await untypedRpc<Review[]>('directory_pending');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  const selected = queue.data?.find((row) => row.entity_id === target && row.kind === action);
  async function save(approve: boolean) {
    setBusy(true);
    try {
      const { error } = await untypedRpc('directory_admin', {
        action: action === 'spot' && !approve ? 'withdraw_spot' : action,
        target,
        params: {
          reason: reason.trim(),
          label: reason.trim(),
          digits: Number(digits),
          trusted: approve,
          verdict: approve ? 'supported' : 'unsupported',
        },
      });
      if (error) throw new Error(error.message);
      setReason('');
      setTarget('');
      await queue.refetch();
      toast.success('Directory decision saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save decision');
    } finally {
      setBusy(false);
    }
  }
  const valid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(target);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Directory evidence
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle>Directory evidence</DialogTitle>
        {queue.isError && <p role="alert">Unable to load reviews</p>}
        <div className="max-h-40 overflow-y-auto">
          {queue.data
            ?.filter((row) => (action === 'spot' ? row.kind === 'spot' : row.kind !== 'spot'))
            .map((row) => (
              <Button
                key={row.entity_id}
                variant="ghost"
                className="w-full justify-start"
                onClick={() => {
                  setAction(row.kind);
                  setTarget(row.entity_id);
                  setReason('');
                }}
              >
                {row.name} · {row.kind}
              </Button>
            ))}
        </div>
        {selected && (
          <p className="break-words text-sm">
            {selected.evidence.basis} · {selected.evidence.source} {selected.evidence.quote}
          </p>
        )}
        <select
          aria-label="Decision type"
          className="rounded-element border bg-background p-2"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setTarget('');
            setReason('');
          }}
        >
          <option value="venue">Venue or hotel</option>
          <option value="organization">Organization</option>
          <option value="trust">Member trust</option>
          <option value="spot">Informal spot</option>
        </select>
        <Input
          placeholder={action === 'trust' ? 'Member UUID' : 'Listing UUID'}
          aria-label="Target UUID"
          value={target}
          onChange={(e) => setTarget(e.target.value.trim())}
        />
        {action !== 'trust' && (
          <Input
            aria-label="Reason or moderated label"
            placeholder={
              action === 'spot' ? 'Public label without identifying details' : 'Evidence and reason'
            }
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        {action === 'spot' && (
          <label>
            Coordinate precision
            <select
              className="ml-2 rounded-element border bg-background p-2"
              value={digits}
              onChange={(e) => setDigits(e.target.value)}
            >
              <option value="1">Approx. 11 km</option>
              <option value="2">Approx. 1 km</option>
              <option value="3">Approx. 110 m</option>
            </select>
          </label>
        )}
        <div className="flex gap-2">
          <Button
            disabled={busy || !valid || (action !== 'trust' && !reason.trim())}
            onClick={() => save(true)}
          >
            {action === 'trust' ? 'Grant trust' : 'Approve'}
          </Button>
          <Button
            variant="outline"
            disabled={busy || !valid || (!['trust', 'spot'].includes(action) && !reason.trim())}
            onClick={() => save(false)}
          >
            {action === 'trust' ? 'Revoke trust' : 'Hide'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
