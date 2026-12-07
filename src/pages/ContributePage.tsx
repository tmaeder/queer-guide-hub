import { PublicPagePhoto } from '@/components/editorial/PublicPagePhoto';
import { useLocation, useParams } from 'react-router';
import { ContributeDialog, type ContributeBranch } from '@/components/contribute/ContributeDialog';

export default function ContributePage({ type }: { type?: string } = {}) {
  const params = useParams<{ contentType?: string }>();
  const location = useLocation();
  const slug = type ?? params.contentType ?? location.pathname.split('/').filter(Boolean).pop();
  const isRoot = slug === 'submit';
  const initialBranch: ContributeBranch = isRoot
    ? 'chooser'
    : slug === 'feedback'
      ? 'feedback'
      : 'add';

  return (
    <ContributeDialog
      mode="page"
      chooserMedia={
        isRoot ? (
          <PublicPagePhoto slug="submit" className="mb-8 mt-0 max-sm:hidden [&_img]:max-h-48" />
        ) : undefined
      }
      initialBranch={initialBranch}
      initialType={!isRoot && slug !== 'feedback' ? slug : undefined}
    />
  );
}
