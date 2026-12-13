import { useTranslation } from 'react-i18next';
import { TravelLinkCard } from '@/components/travel/TravelLinkCard';
import { Bus, Shield, ExternalLink } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

const MARKER = '452012';

interface TransferSectionProps {
  city: string;
  equalityScore?: number | null;
  airportCode?: string | null;
  compact?: boolean;
}

function buildKiwitaxiUrl(city: string): string {
  return `https://kiwitaxi.com/search?location=${encodeURIComponent(city)}&partner_id=${MARKER}`;
}

function buildGetTransferUrl(city: string): string {
  return `https://www.gettransfer.com/en?utm_source=travelpayouts&utm_medium=affiliate&location=${encodeURIComponent(city)}`;
}

export function TransferSection({
  city,
  equalityScore,
  airportCode,
  compact = false,
}: TransferSectionProps) {
  const { t } = useTranslation();
  const isLowSafety = equalityScore != null && equalityScore < 50;
  const kiwitaxiUrl = buildKiwitaxiUrl(city);
  const getTransferUrl = buildGetTransferUrl(city);

  if (compact) {
    return (
      <TravelLinkCard
        icon={Bus}
        title={
          isLowSafety
            ? t('pages.travel.packages.transfer.privateRecommended', 'Private transfer recommended')
            : t('pages.travel.packages.transfer.airportTransfer', 'Airport transfer in {{city}}', {
                city,
              })
        }
        note={
          isLowSafety
            ? t(
                'pages.travel.packages.transfer.saferNote',
                'Private transfers are safer in destinations with lower equality scores',
              )
            : t('pages.travel.packages.transfer.fixedPrice', 'Fixed price, booked ahead')
        }
        cta={t('pages.travel.packages.transfer.book', 'Book a transfer')}
        href={kiwitaxiUrl}
        warn={isLowSafety}
      />
    );
  }

  return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        <Bus size={18} className="text-primary" />
        <p className="font-semibold text-base">
          Airport Transfers{airportCode ? ` (${airportCode})` : ''}
        </p>
        {isLowSafety && (
          <div className="flex items-center gap-1 ml-2">
            <Shield size={14} style={{ color: 'hsl(var(--warning))' }} />
            <p className="text-xs font-semibold" style={{ color: 'hsl(var(--warning))' }}>
              Recommended
            </p>
          </div>
        )}
      </div>

      {isLowSafety && (
        /* Same defect as the compact tile above, and the contract test could
           never have found it: it renders only when `isLowSafety`, and the
           audited routes (/city/berlin, /country/germany) are all
           high-equality. Fixed with its sibling rather than left for the first
           low-equality city page to ship it. */
        <div
          className="mb-4 rounded-element p-4"
          style={{ backgroundColor: 'hsl(var(--warning) / 0.15)' }}
        >
          <p className="text-xs">
            This destination has a lower LGBTQ+ safety score. We recommend booking a private
            transfer for a safer, more comfortable arrival.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="font-semibold text-sm mb-1">Kiwitaxi</p>
            <p className="text-xs text-muted-foreground mb-4">
              Pre-booked airport pickup, fixed price, meet & greet
            </p>
            <Button
              size="sm"
              className="w-full"
              onClick={() => window.open(kiwitaxiUrl, '_blank', 'noopener')}
            >
              <ExternalLink size={14} className="mr-1" />
              Book Transfer
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="font-semibold text-sm mb-1">GetTransfer</p>
            <p className="text-xs text-muted-foreground mb-4">
              Private drivers, any route, competitive bidding
            </p>
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              onClick={() => window.open(getTransferUrl, '_blank', 'noopener')}
            >
              <ExternalLink size={14} className="mr-1" />
              Get Quotes
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
