import { useState } from 'react';
import { CalendarDays, MapPin, MoreVertical, Route, Users } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import type { TripWithDetails } from '@/hooks/useTrips';
import { canDeleteTrip } from '@/hooks/useTrips';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TripDeleteDialog } from './TripDeleteDialog';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { resolveTripTitle } from './tripTitle';
import { isValidImageUrl } from '@/lib/images/resolveEntityImage';

interface Props {
  trip: TripWithDetails;
  dateRange: string | null;
  statusLabel: string;
}

function firstTripImage(trip: TripWithDetails): string | null {
  if (isValidImageUrl(trip.cover_image_url)) return trip.cover_image_url;
  for (const place of trip.trip_places) {
    const candidate =
      place.events?.images?.[0] ?? place.hotels?.images?.[0] ?? place.venues?.images?.[0];
    if (isValidImageUrl(candidate)) return candidate;
  }
  return null;
}

export function TripWorkspaceHero({ trip, dateRange, statusLabel }: Props) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const canDelete = canDeleteTrip(trip, user?.id);
  const title = resolveTripTitle(trip, t);
  const image = firstTripImage(trip);
  const visibleMembers = trip.trip_members.slice(0, 4);
  const hasStay = trip.trip_places.some((place) => Boolean(place.hotel_id));
  const hasPlan = trip.trip_days.length > 0 && trip.trip_places.length > 0;
  const nextLabel = !trip.start_date
    ? t('trips.workspace.next.dates', 'Start shaping the days')
    : !hasStay
      ? t('trips.workspace.next.stay', 'Choose a place to stay')
      : !hasPlan
        ? t('trips.workspace.next.plan', 'Build the first day')
        : t('trips.workspace.next.continue', 'Continue the plan');
  const nextHref = !hasStay
    ? `/trips/${trip.id}?view=plan&section=prepare`
    : `/trips/${trip.id}?view=plan&section=plan#trip-itinerary`;

  return (
    <header
      className={`relative grid items-center gap-6 overflow-hidden rounded-container bg-track-ring p-4 text-white sm:p-8 ${image ? 'lg:grid-cols-2' : ''}`}
    >
      {image && (
        <img
          src={image}
          alt=""
          className="mx-auto h-auto max-h-80 max-w-full rounded-container object-contain lg:order-last lg:max-h-96"
          aria-hidden="true"
        />
      )}
      {!image && trip.primary_city_name && (
        <div
          aria-hidden="true"
          className="absolute right-8 top-8 hidden rotate-2 border-2 border-white/55 px-4 py-4 text-center text-white/90 md:block"
        >
          <span className="block text-3xs font-semibold uppercase tracking-[0.24em]">
            queer.guide
          </span>
          <span className="mt-1 block max-w-36 truncate font-display text-xl uppercase tracking-tight">
            {trip.primary_city_name}
          </span>
        </div>
      )}
      <div
        className={`relative grid min-w-0 gap-6 ${image ? '' : 'md:pt-20 md:grid-cols-[minmax(0,1fr)_auto] md:items-end'}`}
      >
        <div className="min-w-0">
          <LocalizedLink
            to="/hub/plans"
            className="mb-6 inline-flex min-h-11 items-center text-sm font-medium text-white/80 no-underline hover:text-white"
          >
            ← {t('trips.backToTrips', 'My trips')}
          </LocalizedLink>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide text-white/85">
            <span className="rounded-full border border-white/30 bg-black/20 px-4 py-1 backdrop-blur-sm">
              {statusLabel}
            </span>
            {trip.primary_city_name ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" aria-hidden />
                {trip.primary_city_name}
              </span>
            ) : null}
          </div>
          <h1 className="max-w-3xl break-words text-balance font-display text-headline leading-tight tracking-tight text-white sm:text-display">
            {title}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-white/85">
            {dateRange ? (
              <span className="inline-flex items-center gap-2">
                <CalendarDays className="h-4 w-4" aria-hidden />
                {dateRange}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-2">
              <Route className="h-4 w-4" aria-hidden />
              {t('trips.planner.placesCount', { count: trip.trip_places.length })}
            </span>
            {trip.trip_members.length > 0 ? (
              <span className="inline-flex items-center gap-2">
                <Users className="h-4 w-4" aria-hidden />
                {t('trips.workspace.travellers', '{{count}} travellers', {
                  count: trip.trip_members.length,
                })}
              </span>
            ) : null}
          </div>
        </div>

        <div
          className={`flex flex-wrap items-center gap-4 ${image ? '' : 'md:max-w-xs md:justify-end'}`}
        >
          {visibleMembers.length > 0 ? (
            <div
              className="flex gap-1"
              aria-label={t('trips.workspace.travellerList', 'Trip travellers')}
            >
              {visibleMembers.map((member) => (
                <Avatar key={member.id} className="h-10 w-10 border-2 border-white/70">
                  {member.profiles?.avatar_url ? (
                    <AvatarImage
                      src={member.profiles.avatar_url}
                      alt={member.profiles.display_name ?? ''}
                    />
                  ) : null}
                  <AvatarFallback>
                    {(member.profiles?.display_name ?? 'T').slice(0, 1)}
                  </AvatarFallback>
                </Avatar>
              ))}
            </div>
          ) : null}
          <LocalizedLink
            to={nextHref}
            className="inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-bold text-black no-underline shadow-[0_12px_28px_hsl(0_0%_0%/0.22)] transition-[transform,box-shadow] duration-normal hover:-translate-y-1 hover:shadow-[0_16px_32px_hsl(0_0%_0%/0.30)] active:translate-y-0"
          >
            {nextLabel} →
          </LocalizedLink>
          {canDelete ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  aria-label={t('trips.workspace.actionsAria', 'Trip actions')}
                  className="size-11 rounded-full border border-white/40 bg-black/30 p-0 text-white backdrop-blur-sm hover:bg-black/50 hover:text-white"
                >
                  <MoreVertical size={18} aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setDeleteOpen(true)} className="text-destructive">
                  {t('trips.card.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
      {canDelete ? (
        <TripDeleteDialog
          tripId={trip.id}
          title={title}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          onDeleted={() => navigate('/hub/plans')}
        />
      ) : null}
    </header>
  );
}
