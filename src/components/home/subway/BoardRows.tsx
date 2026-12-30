import { packPhotoGrid } from '@/components/ui/photoGrid';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { RouteBullet } from '@/components/transit/RouteBullet';
import { EventDateBadge } from '@/components/transit/EventDateBadge';
import { eventTypeIcon } from '@/components/events/eventTypeIcon';
import { Image } from '@/components/ui/Image';
import type { NearYouRow } from '@/hooks/useHomeNearYou';

const SKELETONS = 4;

function BoardCard({
  row,
  locale,
  compact = false,
}: {
  row: NearYouRow;
  locale: string;
  compact?: boolean;
}) {
  const href =
    row.kind === 'event' ? `/events/${row.slug || row.id}` : `/venues/${row.slug || row.id}`;
  return (
    <LocalizedLink
      to={href}
      className={
        compact
          ? 'flex items-center gap-2 p-2 no-underline hover:bg-surface-container'
          : 'group flex min-w-0 flex-col overflow-hidden rounded-container bg-card no-underline shadow-soft motion-safe:transition-transform motion-safe:hover:-translate-y-1 '
      }
    >
      <Image
        src={row.image ?? null}
        alt=""
        aspect="card"
        imageRole={compact ? 'thumb' : 'cover'}
        rounded={compact ? 'element' : 'none'}
        frameClassName={compact ? 'w-24 shrink-0' : undefined}
        fallbackEntityType={row.kind}
        fallbackIcon={row.eventType ? eventTypeIcon(row.eventType) : undefined}
        fallbackKey={row.id}
        sizes={compact ? '96px' : '(min-width: 1024px) 26vw, 50vw'}
      />
      <span
        className={
          compact ? 'flex min-w-0 flex-1 items-center gap-2' : 'flex items-start gap-2 p-2'
        }
      >
        {row.kind === 'event' && row.startDate ? (
          <EventDateBadge
            className="w-11"
            startDate={row.startDate}
            locale={locale}
            timeZone={row.timezone}
            datePrecision={row.datePrecision}
          />
        ) : (
          !compact && <RouteBullet type={row.kind} size={36} decorative />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="line-clamp-3 break-words text-15 font-bold leading-snug">
            {row.title}
          </span>
          {row.via && ' '}
          {row.via && (
            <span className="line-clamp-2 break-words text-13 text-muted-foreground">
              {row.via}
            </span>
          )}
        </span>
      </span>
    </LocalizedLink>
  );
}
export function BoardRows({ rows, locale }: { rows: NearYouRow[]; locale: string }) {
  return (
    <>
      {/* Phones: one compact list, all four visible without swiping. */}
      <div
        data-layout="list"
        className="divide-y divide-border overflow-hidden rounded-container bg-card sm:hidden"
      >
        {rows.slice(0, 4).map((r) => (
          <BoardCard compact key={`${r.kind}:${r.id}`} row={r} locale={locale} />
        ))}
      </div>
      <div
        ref={packPhotoGrid}
        className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        {rows.map((r) => (
          <BoardCard key={`${r.kind}:${r.id}`} row={r} locale={locale} />
        ))}
      </div>
    </>
  );
}

/** Loading state at the real shapes, so nothing jumps. The caller's wrapper carries aria-busy. */
export function BoardRowsSkeleton() {
  return (
    <div>
      <div className="divide-y divide-border overflow-hidden rounded-container bg-card sm:hidden">
        {Array.from({ length: SKELETONS }).map((_, i) => (
          <div key={i} aria-hidden="true" className="flex items-center gap-4 p-2">
            <div className="size-24 rounded-element bg-muted motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
      <div className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: SKELETONS }).map((_, i) => (
          <div key={i} aria-hidden="true" className="overflow-hidden rounded-container bg-card">
            <div className="aspect-[16/10] bg-muted motion-safe:animate-pulse" />
            <div className="h-[76px]" />
          </div>
        ))}
      </div>
    </div>
  );
}
