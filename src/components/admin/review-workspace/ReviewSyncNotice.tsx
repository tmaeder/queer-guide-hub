import { Link } from 'react-router';
import { useReviewSyncStatus } from '@/hooks/useReviewSyncStatus';

const when = (value: string | null) =>
  value
    ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : 'not recorded yet';

/** States when the list last matched its sources. A list that stopped syncing looks complete. */
export function ReviewSyncNotice() {
  const { data, isError, isLoading } = useReviewSyncStatus();
  if (isLoading) return null;
  if (isError || !data)
    return (
      <p role="status" className="py-1 text-xs text-muted-foreground">
        List sync status is unavailable.
      </p>
    );
  if (data.state === 'current')
    return (
      <p className="py-1 text-xs text-muted-foreground">
        List synced {when(data.last_complete_at)}
      </p>
    );
  if (data.state === 'catching_up')
    return (
      <p role="status" className="py-1 text-xs">
        List is catching up: {data.pending_cases.toLocaleString()} changed cases are not shown yet.
        Last complete sync: {when(data.last_complete_at)}.
      </p>
    );
  return (
    <div role="alert" className="my-2 rounded-element bg-muted px-4 py-2 text-sm">
      <strong>{data.state === 'paused' ? 'List sync is paused.' : 'List sync is late.'}</strong>{' '}
      {data.auto_paused && 'It stopped after repeated failures. '}
      Finished cases may still be listed and new ones may be missing. Last run:{' '}
      {when(data.last_run_at)}.{' '}
      <Link to="/admin/automation" className="underline underline-offset-4">
        View automation
      </Link>
    </div>
  );
}
