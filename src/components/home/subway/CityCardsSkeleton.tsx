import { LoadingRegion } from '@/components/ui/loading-region';
import { Skeleton } from '@/components/ui/skeleton';
export const CITY_GUIDE_COUNT = 4;
/** Countries, and separately villages, mixed in beside the cities. */
export const PLACE_GUIDE_COUNT = 2;
const CARD_COUNT = CITY_GUIDE_COUNT + 2 * PLACE_GUIDE_COUNT;

export function CityCardsSkeleton() {
  return (
    <LoadingRegion className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: CARD_COUNT }, (_, index) => (
        <div key={index} aria-hidden="true" className="overflow-hidden rounded-container bg-card">
          <Skeleton className="aspect-[16/10] h-auto w-full rounded-none" />
          <div className="min-h-28 p-4">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="mt-2 h-4 w-1/2" />
            <Skeleton className="mt-2 h-4 w-1/3" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}
