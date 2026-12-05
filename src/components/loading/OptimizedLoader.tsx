import { Loading } from '@/components/ui/loading';
import { LoadingRegion } from '@/components/ui/loading-region';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { Skeleton, SkeletonRow } from '@/components/ui/skeleton';
import { Card, CardContent } from '@/components/ui/card';

interface OptimizedLoaderProps {
  type?: 'profile' | 'dashboard' | 'list' | 'card' | 'full';
  count?: number;
  showTitle?: boolean;
}

export const OptimizedLoader = ({
  type = 'card',
  count = 1,
  showTitle = true,
}: OptimizedLoaderProps) => {
  if (type === 'full') {
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <Loading size="lg" />
      </div>
    );
  }
  if (type === 'list' || type === 'card') {
    return <PageLoadingState count={count} variant={type === 'list' ? 'list' : 'card'} />;
  }
  if (type === 'profile') {
    return (
      <LoadingRegion className="flex w-full flex-col gap-6 p-6">
        {showTitle && (
          <div className="flex items-center gap-4">
            <Skeleton variant="circular" className="size-20" />
            <div className="min-w-0 flex-1 space-y-4">
              <Skeleton className="h-7 w-2/5" />
              <Skeleton className="w-3/5" />
            </div>
          </div>
        )}
        <div className="grid gap-6 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Card key={index}>
              <CardContent className="space-y-4 p-6">
                <Skeleton className="mb-4 h-6 w-1/2" />
                <Skeleton />
                <Skeleton className="w-4/5" />
                <Skeleton className="w-3/5" />
              </CardContent>
            </Card>
          ))}
        </div>
      </LoadingRegion>
    );
  }
  return (
    <LoadingRegion className="flex flex-col gap-6">
      <div className="grid gap-6 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Card key={index}>
            <CardContent className="space-y-4 p-6">
              <Skeleton className="w-2/5" />
              <Skeleton className="h-8 w-1/3" />
              <Skeleton className="h-3 w-3/5" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="p-4">
          {Array.from({ length: 5 }, (_, index) => (
            <SkeletonRow key={index} />
          ))}
        </CardContent>
      </Card>
    </LoadingRegion>
  );
};
