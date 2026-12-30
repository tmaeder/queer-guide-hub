import { packPhotoGrid } from '@/components/ui/photoGrid';
import { ExternalImg } from '@/components/ui/ExternalImg';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import type { TopHotelCity } from '@/hooks/useHotelDiscovery';
import { getFallbackImage } from '@/utils/fallbackImages';
import { isValidImageUrl } from '@/lib/images/resolveEntityImage';
import { CityNetwork } from '@/components/home/subway/CityNetwork';
import { hasCityNetwork } from '@/components/home/subway/cityNetworkAvailability';

interface DestinationTilesProps {
  cities: TopHotelCity[];
}

export function DestinationTiles({ cities }: DestinationTilesProps) {
  if (!cities.length) return null;
  return (
    <div ref={packPhotoGrid} className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
      {cities.map((c) => {
        const fallback = getFallbackImage('place', c.city_id);
        const hasOwnImage = isValidImageUrl(c.image_url);
        // `isValidImageUrl` is a type guard, so this ternary (not the boolean)
        // is what narrows `string | null` to `string`.
        const img = isValidImageUrl(c.image_url) ? c.image_url : fallback;
        // No real photo but a real network: draw the city rather than serve a
        // stock skyline that belongs to nowhere in particular.
        const showNetwork = !hasOwnImage && hasCityNetwork(c.slug);
        const href = `/hotels?city=${encodeURIComponent(c.slug ?? c.name)}`;
        return (
          <LocalizedLink
            key={c.city_id}
            to={href}
            className="relative block group overflow-hidden rounded-container self-start bg-card no-underline"
            style={{ color: 'inherit' }}
          >
            {showNetwork ? (
              <div className="aspect-[4/3] flex items-center justify-center bg-background p-4">
                <CityNetwork slug={c.slug} variant="thumb" className="h-full" />
              </div>
            ) : (
              <ExternalImg
                src={img}
                cfWidth={720}
                sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
                fallbackSrc={fallback}
                alt=""
                className="block w-full h-auto max-h-96 object-contain"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="p-4 text-foreground">
              <p className="font-semibold text-base leading-tight">{c.name}</p>
              <p className="text-xs opacity-90 mt-0.5">
                {c.hotel_count} {c.hotel_count === 1 ? 'hotel' : 'hotels'}
                {c.country ? ` · ${c.country}` : ''}
              </p>
            </div>
          </LocalizedLink>
        );
      })}
    </div>
  );
}
