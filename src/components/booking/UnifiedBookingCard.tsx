import { Plane, ArrowRight, ExternalLink, Hotel, MapPin, Star, Ticket } from '@/components/icons';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { BookingResult } from '@/lib/booking/types';
import { formatPrice } from '@/lib/booking/price';
import { trackTravelEvent } from '@/utils/travelAnalytics';

interface UnifiedBookingCardProps {
  result: BookingResult;
  originCity?: string;
  onAddToTrip?: (result: BookingResult) => void;
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatDuration(minutes: number | undefined): string {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

const verticalIcons = {
  flight: Plane,
  hotel: Hotel,
  activity: Ticket,
};

export function UnifiedBookingCard({ result, originCity, onAddToTrip }: UnifiedBookingCardProps) {
  const Icon = verticalIcons[result.vertical];

  const handleBook = () => {
    trackTravelEvent('booking_click', {
      provider: result.provider,
      vertical: result.vertical,
      title: result.title,
      price: result.price,
      currency: result.currency,
    });

    if (result.bookingUrl) {
      // No "blocked popup" fallback: with noopener, window.open() returns null
      // by spec even when the tab opened, so a `if (!win) location.href = …`
      // fallback also navigated this tab away on every click.
      window.open(result.bookingUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const hasPrice = typeof result.price === 'number' && result.price > 0;
  // A partner "browse this city" link has no photo and no price: give it a
  // plate and an invitation instead of a bare row reading "Price on request".
  const isBrowse = result.vertical === 'activity' && !result.imageUrl && !hasPrice;

  return (
    <Card className={isBrowse ? 'card-lift overflow-hidden' : undefined}>
      {result.imageUrl ? (
        <img
          src={result.imageUrl}
          alt={result.title}
          style={{ width: '100%', height: 140, objectFit: 'contain' }}
        />
      ) : isBrowse ? (
        <div className="flex h-36 flex-col items-center justify-center gap-2 bg-muted">
          <span className="grid size-14 place-items-center rounded-full bg-card shadow-soft">
            <Ticket size={26} aria-hidden />
          </span>
          <span className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
            Tours · tickets · nights out
          </span>
        </div>
      ) : null}
      <CardContent className="p-4">
        <div className="flex justify-between items-start mb-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <Icon style={{ height: 16, width: 16 }} className="shrink-0 text-primary" />
            {result.vertical === 'flight' ? (
              <div className="flex items-center gap-1">
                <span className="font-bold text-sm">{result.originIata}</span>
                <ArrowRight size={14} />
                <span className="font-bold text-sm">{result.destinationIata}</span>
              </div>
            ) : (
              <p className="font-bold text-sm truncate">{result.title}</p>
            )}
          </div>
          {hasPrice && (
            <Badge className="ml-2 font-bold text-sm">
              {formatPrice(result.price, result.currency)}
            </Badge>
          )}
        </div>

        {result.vertical === 'flight' && originCity && (
          <p className="text-xs text-muted-foreground mb-2">
            {originCity} to {result.destinationIata}
          </p>
        )}

        {result.vertical === 'hotel' && (
          <div className="flex items-center gap-1 mb-2">
            {result.starRating && result.starRating > 0 && (
              <div className="flex items-center gap-0.5">
                {Array.from({ length: result.starRating }).map((_, i) => (
                  <Star
                    key={i}
                    size={12}
                    style={{ fill: 'currentColor' }}
                    className="text-primary"
                  />
                ))}
              </div>
            )}
            {result.rating && (
              <Badge className="text-xs2" variant="outline" style={{ height: 20 }}>
                {result.rating.toFixed(1)}
              </Badge>
            )}
            {result.lgbtqFriendly && (
              <Badge className="text-xs2" variant="outline" style={{ height: 20 }}>
                LGBTQ+ Friendly
              </Badge>
            )}
          </div>
        )}

        {result.vertical === 'flight' && (
          <div className="flex gap-2 flex-wrap mb-4 items-center">
            {result.departureDate && (
              <span className="text-xs text-muted-foreground">
                {formatDate(result.departureDate)}
                {result.returnDate && ` - ${formatDate(result.returnDate)}`}
              </span>
            )}
            {result.airline && (
              <Badge className="text-xs2" variant="outline" style={{ height: 20 }}>
                {result.airline}
              </Badge>
            )}
            {result.stops === 0 ? (
              <Badge className="text-xs2" variant="outline" style={{ height: 20 }}>
                Direct
              </Badge>
            ) : result.stops !== undefined ? (
              <Badge className="text-xs2" variant="outline" style={{ height: 20 }}>
                {result.stops} stop{result.stops > 1 ? 's' : ''}
              </Badge>
            ) : null}
            {result.duration && (
              <span className="text-xs text-muted-foreground">
                {formatDuration(result.duration)}
              </span>
            )}
          </div>
        )}

        {isBrowse && (
          <p className="mb-4 text-13 text-muted-foreground">
            Guided walks, queer history tours, shows and day trips, picked by a partner and bookable
            in a few taps.
          </p>
        )}

        {result.vertical === 'activity' && result.durationText && (
          <p className="text-xs text-muted-foreground mb-2">{result.durationText}</p>
        )}

        {result.originalPrice && result.originalPrice > result.price && (
          <p className="text-xs text-muted-foreground line-through mb-1">
            {formatPrice(result.originalPrice, result.currency)}
          </p>
        )}

        <div className="flex gap-2">
          <Button size="sm" className="flex-1" onClick={handleBook}>
            <ExternalLink size={14} className="mr-1.5" />
            {isBrowse
              ? 'Explore activities'
              : `Book ${result.vertical === 'flight' ? 'Flight' : result.vertical === 'hotel' ? 'Hotel' : 'Activity'}`}
          </Button>
          {onAddToTrip && (
            <Button size="sm" variant="outline" onClick={() => onAddToTrip(result)}>
              <MapPin size={14} />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
