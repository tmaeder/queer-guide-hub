import { Navigate, useSearchParams } from 'react-router';
import { useKnowledgeReviewIndex } from '@/hooks/knowledge/useKnowledgeReviewIndex';
import { knowledgeEditorPath } from '@/lib/knowledge/reviewIntegration';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';

export default function AdminKnowledgeEditorial() {
  const [params] = useSearchParams();
  const id = params.get('entry');
  const query = useKnowledgeReviewIndex(Boolean(id));
  if (!id) return <Navigate to="/admin?queue=knowledge-editorial" replace />;
  if (query.isLoading) return <TrackLoader size={22} label="Opening editorial review" />;
  if (query.error)
    return (
      <div role="alert">
        <p>Could not open this editorial review.</p>
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </div>
    );
  const entry = query.data?.items.find((item) => item.entry.id === id)?.entry;
  return (
    <Navigate
      to={entry ? knowledgeEditorPath(entry) : '/admin?queue=knowledge-editorial'}
      replace
    />
  );
}
