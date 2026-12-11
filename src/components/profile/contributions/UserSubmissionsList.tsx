import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';
import { useSubmissionRejectionReasons } from '@/hooks/useSubmissionRejectionReasons';
import { useUserSubmissions } from '@/hooks/useUserSubmissions';
import { describeRejection } from '@/lib/submissionRejectionReasons';

const DECLINED = ['rejected', 'duplicate', 'needs_info'];

/** The signed-in user's community submissions with review status. Own profile only. */
export function UserSubmissionsList() {
  const { user } = useAuth();
  const { data: submissions = [], isLoading } = useUserSubmissions(user?.id, true);
  const hasRejected = submissions.some((s) => !s.promoted && s.status === 'rejected');
  const { data: reasons = {} } = useSubmissionRejectionReasons(!!user?.id && hasRejected);

  if (isLoading) {
    return <div className="h-20 rounded-container bg-card" />;
  }
  if (submissions.length === 0) {
    return <p className="text-sm text-muted-foreground">No submissions yet.</p>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {submissions.map((s) => (
        <li key={s.id} className="flex flex-col gap-1 rounded-element bg-card px-4 py-2">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{s.name ?? s.content_type}</p>
              <p className="text-2xs uppercase tracking-wider text-muted-foreground">
                {s.content_type} · {new Date(s.submitted_at).toLocaleDateString()}
              </p>
            </div>
            <Badge variant={s.promoted ? 'default' : 'outline'} className="rounded-badge shrink-0">
              {s.promoted ? 'published' : s.status}
            </Badge>
          </div>
          {!s.promoted && DECLINED.includes(s.status) && (
            <SubmissionReason
              note={s.reviewer_notes}
              checks={describeRejection(reasons[s.id] ?? [])}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

/** Why a submission was declined: the reviewer's note, else the failed automatic checks. */
function SubmissionReason({ note, checks }: { note: string | null; checks: string[] }) {
  if (note) {
    return <p className="text-sm text-muted-foreground">{note}</p>;
  }
  if (checks.length === 0) return null;
  return (
    <div className="text-sm text-muted-foreground">
      <p>Not published:</p>
      <ul className="list-disc pl-4">
        {checks.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}
