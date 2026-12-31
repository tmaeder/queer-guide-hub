import { packPhotoGrid } from '@/components/ui/photoGrid';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { RouteBullet } from '@/components/transit/RouteBullet';
import { eventDateParts } from '@/components/transit/eventDateParts';
import { eventTypeIcon } from '@/components/events/eventTypeIcon';
import { Image } from '@/components/ui/Image';
import type { NearYouRow } from '@/hooks/useHomeNearYou';

const SKELETONS = 4;

function BoardCard({ row, locale }: { row: NearYouRow; locale: string }) {
  const href =
    row.kind === 'event' ? `/events/${row.slug || row.id}` : `/venues/${row.slug || row.id}`;
  const date = row.startDate
    ? eventDateParts(row.startDate, locale, row.timezone, undefined, row.datePrecision)
    : null;
  return (
    <LocalizedLink
      to={href}
      className="group flex min-w-0 flex-col overflow-hidden rounded-container bg-card no-underline shadow-soft motion-safe:transition-transform motion-safe:hover:-translate-y-1"
    >
      <Image
        src={row.image ?? null}
        alt=""
        aspect="card"
        imageRole="cover"
        rounded="none"
        className="max-h-none"
        fallbackEntityType={row.kind}
        fallbackIcon={row.eventType ? eventTypeIcon(row.eventType) : undefined}
        fallbackKey={row.id}
        sizes="(min-width: 1024px) 30vw, 50vw"
      />
      <span className="flex grow flex-col items-start justify-evenly gap-1 p-2.5 sm:p-4 max-[360px]:p-2">
        {row.kind === 'event' && date && row.startDate ? (
          <time
            className="transit-marker rounded-badge bg-track-blue px-2 py-1 text-xs font-bold leading-none tabular-nums text-black"
            dateTime={row.datePrecision === 'day' ? row.startDate.slice(0, 10) : row.startDate}
          >
            <span className="sr-only">{date.full}</span>
            <span aria-hidden="true">
              {date.top} {date.day}
            </span>
            {date.time && ' · ' + date.time}
          </time>
        ) : (
          row.kind !== 'event' && <RouteBullet type={row.kind} size={28} decorative />
        )}
        <span className="break-words text-15 font-bold leading-tight sm:text-body-lg">
          {row.title}
        </span>
        {row.via && ' '}
        {row.via && (
          <span className="break-words text-13 leading-tight text-muted-foreground">{row.via}</span>
        )}
      </span>
    </LocalizedLink>
  );
}

export function BoardRows({ rows, locale }: { rows: NearYouRow[]; locale: string }) {
  return (
    <div
      data-layout="list"
      data-board
      ref={packPhotoGrid}
      className="grid grid-flow-row-dense grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4 [--board-cols:2] lg:[--board-cols:3] xl:[--board-cols:4] max-sm:[&>:nth-child(n+6)]:hidden max-[360px]:[&>:nth-child(5)]:hidden max-[360px]:[--board-cols:1] max-[360px]:grid-cols-1"
    >
      {rows.map((r) => (
        <BoardCard key={r.kind + ':' + r.id} row={r} locale={locale} />
      ))}
    </div>
  );
}

export function BoardRowsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4 [--board-cols:2] lg:[--board-cols:3] xl:[--board-cols:4]">
      {Array.from({ length: SKELETONS }).map((_, i) => (
        <div key={i} aria-hidden="true" className="overflow-hidden rounded-container bg-card">
          <div className="aspect-[16/10] bg-muted motion-safe:animate-pulse" />
          <div className="h-[76px]" />
        </div>
      ))}
    </div>
  );
}
