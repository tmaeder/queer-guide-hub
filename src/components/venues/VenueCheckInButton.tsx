import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { MapPin, Shield } from '@/components/icons';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useVenueCheckins } from '@/hooks/useVenueCheckins';
import { useAuth } from '@/hooks/useAuth';

interface VenueCheckInButtonProps {
  venueId: string;
  venueName: string;
  venueLatitude: number | null;
  venueLongitude: number | null;
  onCheckInSuccess?: () => void;
  /** Compact variant for list cards */
  compact?: boolean;
}

export function VenueCheckInButton({
  venueId,
  venueLatitude,
  venueLongitude,
  onCheckInSuccess,
  compact = false,
}: VenueCheckInButtonProps) {
  const { t } = useTranslation();
  const { checkInAtVenue, loading } = useVenueCheckins();
  const { user } = useAuth();
  const [isPublic, setIsPublic] = useState(false);
  const [locationVisibility, setLocationVisibility] = useState<'private' | 'friends' | 'public'>(
    'private',
  );
  const [showPrivacyDialog, setShowPrivacyDialog] = useState(false);

  if (!user) {
    return null; // Only show for authenticated users
  }

  if (!venueLatitude || !venueLongitude) {
    return null; // Only show if venue has coordinates
  }

  const handleCheckIn = async () => {
    const result = await checkInAtVenue(venueId, venueLatitude, venueLongitude, {
      isPublic,
      locationVisibility,
    });
    if (result.success && onCheckInSuccess) {
      onCheckInSuccess();
      setShowPrivacyDialog(false);
    }
  };

  return (
    <Dialog open={showPrivacyDialog} onOpenChange={setShowPrivacyDialog}>
      <DialogTrigger asChild>
        {compact ? (
          <Button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setShowPrivacyDialog(true);
            }}
            disabled={loading}
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs gap-1"
          >
            <Shield size={12} />
            {t('venues.checkin')}
          </Button>
        ) : (
          <Button onClick={() => setShowPrivacyDialog(true)} disabled={loading} variant="default">
            <Shield size={16} />
            {t('venues.checkin')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Shield size={20} />
            {t('venues.checkInDialog.title')}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-6">
          <div className="p-4 bg-accent rounded-element">
            <div className="flex items-start gap-4">
              <Shield size={20} className="mt-0.5" />
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium">{t('venues.checkInDialog.privacyTitle')}</p>
                <p className="text-xs text-muted-foreground">
                  {t('venues.checkInDialog.privacyBody')}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <Label htmlFor="public-check-in" className="text-sm font-medium">
                {t('venues.checkInDialog.visible')}
              </Label>
              <Switch id="public-check-in" checked={isPublic} onCheckedChange={setIsPublic} />
            </div>

            {isPublic && (
              <div className="flex flex-col gap-2">
                <Label className="text-sm font-medium">
                  {t('venues.checkInDialog.locationVisibility')}
                </Label>
                <Select
                  value={locationVisibility}
                  onValueChange={(value: 'private' | 'friends' | 'public') =>
                    setLocationVisibility(value)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="private">
                      {t('venues.checkInDialog.optionPrivate')}
                    </SelectItem>
                    <SelectItem value="friends">
                      {t('venues.checkInDialog.optionFriends')}
                    </SelectItem>
                    <SelectItem value="public">{t('venues.checkInDialog.optionPublic')}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {locationVisibility === 'friends'
                    ? t('venues.checkInDialog.hintFriends')
                    : locationVisibility === 'public'
                      ? t('venues.checkInDialog.hintPublic')
                      : t('venues.checkInDialog.hintPrivate')}
                </p>
              </div>
            )}
          </div>

          <div className="flex gap-4">
            <Button
              variant="outline"
              onClick={() => setShowPrivacyDialog(false)}
              style={{ flex: 1 }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              onClick={handleCheckIn}
              disabled={loading}
              style={{ flex: 1, alignItems: 'center' }}
              className="flex gap-2"
            >
              {loading ? <TrackLoader size={16} /> : <MapPin size={16} />}
              {loading ? t('venues.checkInDialog.submitting') : t('venues.checkin')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
