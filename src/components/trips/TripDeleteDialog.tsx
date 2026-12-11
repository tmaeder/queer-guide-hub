import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { TripNotDeletedError, useTripMutations } from '@/hooks/useTrips';

interface Props {
  tripId: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Runs after the trip is gone, e.g. to leave its page. */
  onDeleted?: () => void;
}

/** Confirm-and-delete dialog shared by the trip card and the trip page. */
export function TripDeleteDialog({ tripId, title, open, onOpenChange, onDeleted }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { deleteTrip } = useTripMutations();

  const handleConfirm = () => {
    deleteTrip.mutate(tripId, {
      onSuccess: () => {
        toast({
          title: t('trips.toast.deleted'),
          description: t('trips.toast.deletedDescription', { title }),
        });
        onOpenChange(false);
        onDeleted?.();
      },
      onError: (err) => {
        toast({
          title: t('trips.toast.error'),
          description:
            err instanceof TripNotDeletedError
              ? t('trips.toast.notDeleted', 'Only the trip owner can delete this trip.')
              : err.message,
          variant: 'destructive',
        });
        onOpenChange(false);
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('trips.card.deleteTitle')}</DialogTitle>
          <DialogDescription>{t('trips.card.deleteConfirm', { title })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('trips.card.cancel')}
          </Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={deleteTrip.isPending}>
            {deleteTrip.isPending ? t('trips.card.deleting') : t('trips.card.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
