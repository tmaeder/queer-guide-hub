import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import {
  RISK_REASON_LABELS,
  useResolveRiskFlag,
  useRiskFlags,
  type RiskFlagRow,
  type RiskFlagStatus,
} from '@/hooks/useTrustAdmin';

const SOURCE_LABELS: Record<RiskFlagRow['source'], string> = {
  manual: 'Manual',
  rule: 'Rule',
  graph: 'Graph',
  ai: 'AI',
};

const STATUS_LABELS: Record<RiskFlagStatus, string> = {
  open: 'Open',
  confirmed: 'Confirmed',
  dismissed: 'Dismissed',
};

function isExpired(f: RiskFlagRow) {
  return f.status === 'open' && f.expires_at != null && new Date(f.expires_at) <= new Date();
}

function RiskFlagItem({ flag, showUser }: { flag: RiskFlagRow; showUser: boolean }) {
  const resolve = useResolveRiskFlag();
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);

  const act = async (status: RiskFlagStatus) => {
    try {
      await resolve.mutateAsync({ id: flag.id, status, note: note.trim() || undefined });
      toast.success(`Flag ${STATUS_LABELS[status].toLowerCase()}`);
      setEditing(false);
      setNote('');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const name = flag.display_name ?? (flag.username ? `@${flag.username}` : flag.user_id);

  return (
    <li className="flex flex-col gap-2 border-b border-border py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        {showUser && (
          <a
            href={`/user/${flag.user_id}`}
            target="_blank"
            rel="noreferrer"
            className="text-13 font-bold"
          >
            {name}
          </a>
        )}
        <Badge variant={flag.severity >= 4 ? 'destructive' : 'secondary'}>
          Severity {flag.severity}
        </Badge>
        <Badge variant="outline">{RISK_REASON_LABELS[flag.reason_code] ?? flag.reason_code}</Badge>
        <Badge variant="outline">{SOURCE_LABELS[flag.source]}</Badge>
        <Badge variant={flag.status === 'open' ? 'default' : 'secondary'}>
          {isExpired(flag) ? 'Expired' : STATUS_LABELS[flag.status]}
        </Badge>
      </div>

      {flag.note && <p className="m-0 text-13">{flag.note}</p>}

      <p className="m-0 text-2xs text-muted-foreground">
        {new Date(flag.created_at).toLocaleString()}
        {flag.created_by_name ? ` · by ${flag.created_by_name}` : ''}
        {flag.expires_at ? ` · expires ${new Date(flag.expires_at).toLocaleDateString()}` : ''}
        {flag.resolution_note ? ` · ${flag.resolution_note}` : ''}
      </p>

      {editing ? (
        <div className="flex flex-col gap-2">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional decision note"
            rows={2}
            maxLength={2000}
            aria-label="Decision note"
          />
          <div className="flex flex-wrap gap-2">
            {flag.status !== 'confirmed' && (
              <Button
                size="sm"
                variant="destructive"
                disabled={resolve.isPending}
                onClick={() => act('confirmed')}
              >
                Confirm
              </Button>
            )}
            {flag.status !== 'dismissed' && (
              <Button
                size="sm"
                variant="outline"
                disabled={resolve.isPending}
                onClick={() => act('dismissed')}
              >
                Dismiss
              </Button>
            )}
            {flag.status !== 'open' && (
              <Button
                size="sm"
                variant="outline"
                disabled={resolve.isPending}
                onClick={() => act('open')}
              >
                Reopen
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            Decide
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * Flags for one user (`userId`) or the whole queue. A flag is a suspicion, not
 * a verdict: "Confirm" records the decision but deliberately does not suspend
 * or ban — that stays a separate, explicit moderation action.
 */
export function RiskFlagList({
  userId = null,
  status = 'open',
  emptyText = 'No flags.',
}: {
  userId?: string | null;
  status?: RiskFlagStatus | null;
  emptyText?: string;
}) {
  const { data, isLoading, error } = useRiskFlags(status, userId);

  if (isLoading) return <AdminTextSkeleton />;
  if (error) {
    return (
      <p className="m-0 text-13 text-destructive">
        Could not load flags: {(error as Error).message}
      </p>
    );
  }
  if (!data || data.length === 0) {
    return <p className="m-0 text-13 text-muted-foreground">{emptyText}</p>;
  }

  return (
    <ul className="m-0 list-none p-0">
      {data.map((f) => (
        <RiskFlagItem key={f.id} flag={f} showUser={userId == null} />
      ))}
    </ul>
  );
}
