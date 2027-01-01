import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMarketplacePriceHistory } from '@/hooks/useMarketplaceQueries';

const W = 300;
const H = 60;
const PAD = 4;

/**
 * 90-day price sparkline. Inline SVG — this and BudgetTab were the only two
 * public recharts consumers, and a polyline + nearest-point hover readout
 * doesn't justify shipping a 342KB chart library to the marketplace item page.
 */
export function MarketplacePriceHistory({
  listingId,
  currency: listingCurrency,
}: {
  listingId: string;
  currency: string | null | undefined;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n?.language;
  const { data: points, currency } = useMarketplacePriceHistory(listingId, listingCurrency, 90);
  const formatter = useMemo(
    () =>
      currency
        ? new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code' })
        : null,
    [currency, locale],
  );
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const geom = useMemo(() => {
    if (points.length < 2) return null;
    const values = points.map((p) => p.price);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const x = (i: number) => PAD + (i / (points.length - 1)) * (W - PAD * 2);
    const y = (v: number) => H - PAD - ((v - min) / span) * (H - PAD * 2);
    return {
      min,
      max,
      x,
      y,
      path: values
        .map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
        .join(' '),
    };
  }, [points]);

  if (points.length < 2 || !geom || !formatter) return null;

  const latest = points[points.length - 1].price;
  const earliest = points[0].price;
  const delta = latest - earliest;
  const deltaPct = earliest > 0 ? (delta / earliest) * 100 : 0;
  const hovered = hover != null ? points[hover] : null;

  return (
    <div className="rounded-panel bg-card p-6 text-card-foreground md:p-8">
      <div className="flex items-baseline justify-between mb-2">
        <p className="text-sm font-semibold">
          {t('marketplace.product.priceHistory', 'Price (90 days)')} · {currency}
        </p>
        <p className={`text-xs ${delta < 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
          {delta < 0 ? '↓' : delta > 0 ? '↑' : '→'} {formatter.format(Math.abs(delta))} (
          {deltaPct.toFixed(1)}%)
        </p>
      </div>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block w-full"
          style={{ height: H }}
          role="img"
          aria-label={t('marketplace.product.priceTrend', 'Price trend: from {{from}} to {{to}}', {
            from: formatter.format(earliest),
            to: formatter.format(latest),
          })}
          onMouseMove={(e) => {
            const rect = svgRef.current?.getBoundingClientRect();
            if (!rect) return;
            const frac = (e.clientX - rect.left) / rect.width;
            const i = Math.round(frac * (points.length - 1));
            setHover(Math.max(0, Math.min(points.length - 1, i)));
          }}
          onMouseLeave={() => setHover(null)}
        >
          <path
            d={geom.path}
            fill="none"
            stroke="hsl(var(--foreground))"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
          {hovered && hover != null && (
            <circle
              cx={geom.x(hover)}
              cy={geom.y(hovered.price)}
              r={2.5}
              fill="hsl(var(--foreground))"
            />
          )}
        </svg>
        {hovered && hover != null && (
          <div
            className="pointer-events-none absolute -top-1 -translate-x-1/2 -translate-y-full rounded-badge bg-surface-container px-2 py-0.5 text-xs whitespace-nowrap"
            style={{ left: `${(geom.x(hover) / W) * 100}%` }}
          >
            {formatter.format(hovered.price)} ·{' '}
            {new Date(hovered.observed_at).toLocaleDateString(locale)}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between mt-1 text-2xs uppercase tracking-wider text-muted-foreground">
        <span>
          {t('marketplace.product.priceLow', 'Low {{price}}', {
            price: formatter.format(geom.min),
          })}
        </span>
        <span>
          {t('marketplace.product.priceHigh', 'High {{price}}', {
            price: formatter.format(geom.max),
          })}
        </span>
      </div>
    </div>
  );
}
