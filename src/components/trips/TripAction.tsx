import { useId } from 'react';
import { Check, Luggage, Plane } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { AddToTripDialog } from '@/components/trips/AddToTripDialog';
import { CreateTripDialog } from '@/components/trips/CreateTripDialog';
import { Button } from '@/components/ui/button';
import { useActiveTrip } from '@/hooks/useActiveTrip';
import { useEntityTripStatus } from '@/hooks/useEntityTripStatus';
import { useTripCapture } from '@/hooks/useTripCapture';
import type { TripCaptureIntent } from '@/lib/trips/tripCaptureIntent';
import { mismatchMessage, tripContextMismatch } from '@/lib/trips/tripContextMismatch';
import { cn } from '@/lib/utils';

export interface TripActionProps {
  intent: TripCaptureIntent;
  source: string;
  variant?: 'detail' | 'card' | 'compact' | 'icon';
  label?: string;
  className?: string;
  stopPropagation?: boolean;
}

export function TripAction({
  intent,
  source,
  variant = 'detail',
  label,
  className,
  stopPropagation = false,
}: TripActionProps) {
  const { t, i18n } = useTranslation();
  const { activeTrip } = useActiveTrip();
  const noteId = useId();
  const { capture, dialogIntent, closeDialog, isPending } = useTripCapture();
  const entity = intent.kind === 'add_entity' ? intent.entity : null;
  const { data: status, isLoading: statusLoading } = useEntityTripStatus(
    entity?.type ?? 'venue',
    entity?.id,
  );
  const inActive = !!activeTrip && !!status?.tripIds.includes(activeTrip.id);
  // The active trip is a different place or time: do not offer a one-tap add
  // into it. Explain, and open the chooser (pick another trip or create one).
  const mismatch =
    entity && activeTrip && !inActive ? tripContextMismatch(activeTrip, entity) : null;
  const mismatchNote =
    mismatch && entity && activeTrip
      ? mismatchMessage(
          (k, f, v) => t(k, { defaultValue: f, ...(v ?? {}) }),
          activeTrip,
          entity,
          mismatch,
          i18n.language,
        )
      : null;

  const actionLabel =
    label ??
    (intent.kind === 'start_destination'
      ? t('trips.capture.planDestination', 'Plan a trip to {{city}}', {
          city: intent.destination.cityName,
        })
      : intent.kind === 'open_active_trip'
        ? t('trips.contextBar.openTrip', 'Open trip')
        : inActive && activeTrip
          ? t('trips.capture.inTrip', 'In {{trip}}', { trip: activeTrip.title })
          : activeTrip && !mismatch
            ? t('trips.capture.addToActive', 'Add to {{trip}}', { trip: activeTrip.title })
            : t('trips.quietAdd.add', 'Add to a trip'));

  const Icon = intent.kind === 'start_destination' ? Plane : inActive ? Check : Luggage;

  return (
    <>
      <Button
        type="button"
        variant={variant === 'detail' ? 'default' : variant === 'icon' ? 'ghost' : 'outline'}
        size={variant === 'icon' ? 'icon' : 'sm'}
        disabled={isPending || (!!entity && statusLoading)}
        aria-busy={isPending || (!!entity && statusLoading)}
        aria-label={actionLabel}
        aria-describedby={mismatchNote ? noteId : undefined}
        title={mismatchNote && variant === 'icon' ? mismatchNote : undefined}
        onClick={(event) => {
          if (stopPropagation) {
            event.preventDefault();
            event.stopPropagation();
          }
          void capture(intent, {
            source,
            alreadyInActiveTrip: inActive,
            ...(mismatch ? { chooseTrip: true } : {}),
          });
        }}
        className={cn(
          'inline-flex max-w-full items-center gap-1.5',
          variant === 'compact' && 'h-8 px-2 text-xs',
          className,
        )}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {variant !== 'icon' && <span className="truncate">{actionLabel}</span>}
      </Button>
      {mismatchNote ? (
        <span
          id={noteId}
          className={
            variant === 'icon' ? 'sr-only' : 'block basis-full text-13 text-muted-foreground'
          }
        >
          {mismatchNote}
        </span>
      ) : null}

      {dialogIntent?.kind === 'add_entity' ? (
        <AddToTripDialog open onClose={closeDialog} entity={dialogIntent.entity} source={source} />
      ) : null}
      {dialogIntent?.kind === 'start_destination' ? (
        <CreateTripDialog
          open
          onClose={closeDialog}
          initialGeo={dialogIntent.destination}
          initialStart={dialogIntent.startDate}
          initialEnd={dialogIntent.endDate}
          source={source}
        />
      ) : null}
    </>
  );
}
