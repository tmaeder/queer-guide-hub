import { historicSymbolById } from '@/lib/cultural/historicSymbols';
import { cn } from '@/lib/utils';

export function HistoricSymbol({
  id,
  size = 44,
  decorative = false,
  className,
}: {
  id: string;
  size?: number;
  decorative?: boolean;
  className?: string;
}) {
  const symbol = historicSymbolById.get(id);
  if (!symbol) return null;
  const strokeWidth = size < 30 ? 12 : 8;

  return (
    <svg
      viewBox="0 0 240 240"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : `${symbol.name}, ${symbol.era}`}
      aria-hidden={decorative || undefined}
      data-cultural-art="historic-symbol"
      data-symbol-id={id}
    >
      <path
        d={symbol.path}
        fill={symbol.fill}
        stroke="currentColor"
        strokeWidth={symbol.fill === 'none' ? strokeWidth * 2.5 : strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {symbol.accentPath && (
        <path
          d={symbol.accentPath}
          fill={symbol.accentFill}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function HistoricSymbolChip({ id }: { id: string }) {
  const symbol = historicSymbolById.get(id);
  if (!symbol) return null;

  return (
    <span className="inline-flex items-center gap-2 rounded-badge bg-muted px-2 py-1 text-2xs font-bold">
      <HistoricSymbol id={id} size={26} decorative />
      <span>{symbol.name}</span>
      <span className="rounded-badge bg-foreground px-2 py-0.5 font-display text-background">
        {symbol.era}
      </span>
    </span>
  );
}
