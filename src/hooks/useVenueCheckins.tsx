import { useToast } from '@/hooks/use-toast';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { mirrorActivity } from '@/hooks/blueskyActivity';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';

interface SecureVenueCheckin {
  id: string;
  venue_id: string;
  user_id: string;
  checked_in_at: string;
  distance_meters: number;
  is_public: boolean;
  can_view_precise_location: boolean;
  location_data: { latitude: number; longitude: number; precise: boolean } | null;
}

const MAX_CHECKIN_DISTANCE_METERS = 100; // 100 meters radius

export function useVenueCheckins() {
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { t } = useTranslation();

  const getCurrentLocation = (): Promise<GeolocationPosition> => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation is not supported by this browser'));
        return;
      }

      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      });
    });
  };

  const checkInAtVenue = useCallback(
    async (
      venueId: string,
      _venueLat: number,
      _venueLng: number,
      privacySettings = { isPublic: false, locationVisibility: 'private' },
    ) => {
      setLoading(true);

      try {
        // Get current location
        const position = await getCurrentLocation();
        const userLat = position.coords.latitude;
        const userLng = position.coords.longitude;

        // Use secure distance calculation without exposing coordinates
        const { data: distanceData, error: distanceError } = await supabase.rpc(
          'calculate_secure_venue_distance',
          {
            venue_id: venueId,
            user_lat: userLat,
            user_lng: userLng,
          },
        );

        if (distanceError) throw distanceError;

        const distance = distanceData;

        // Check if user is within check-in radius
        if (distance > MAX_CHECKIN_DISTANCE_METERS) {
          toast({
            title: t('venues.checkInDialog.tooFarTitle'),
            description: t('venues.checkInDialog.tooFarBody', {
              max: MAX_CHECKIN_DISTANCE_METERS,
              distance: Math.round(distance),
            }),
            variant: 'destructive',
          });
          return { success: false, distance };
        }

        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error('Login required to check in');

        // Create check-in record with enhanced privacy controls
        const { data, error } = await supabase
          .from('venue_checkins')
          .insert({
            venue_id: venueId,
            user_id: user.id,
            latitude: userLat,
            longitude: userLng,
            distance_meters: distance,
            is_public: privacySettings.isPublic,
            location_visibility: privacySettings.locationVisibility,
            approximate_only: true,
            auto_anonymize_after: '24 hours',
          })
          .select()
          .single();

        if (error) throw error;
        // Only a check-in the user made public may leave Queer Guide.
        if (privacySettings.isPublic)
          mirrorActivity({ kind: 'checkin', entityType: 'venue', entityId: venueId });

        toast({
          title: t('venues.checkInDialog.successTitle'),
          description: privacySettings.isPublic
            ? t('venues.checkInDialog.successPublic')
            : t('venues.checkInDialog.successPrivate'),
        });

        return { success: true, distance, checkin: data };
      } catch (error: unknown) {
        console.error('Check-in error:', error);
        const err = error as { code?: number };
        if (err.code === 1) {
          toast({
            title: t('venues.checkInDialog.deniedTitle'),
            description: t('venues.checkInDialog.deniedBody'),
            variant: 'destructive',
          });
        } else if (err.code === 3) {
          toast({
            title: t('venues.checkInDialog.timeoutTitle'),
            description: t('venues.checkInDialog.timeoutBody'),
            variant: 'destructive',
          });
        } else {
          toast({
            title: t('venues.checkInDialog.failedTitle'),
            description: t('venues.checkInDialog.failedBody'),
            variant: 'destructive',
          });
        }

        return { success: false, error };
      } finally {
        setLoading(false);
      }
    },
    [toast, t],
  );

  const getVenueCheckins = useCallback(async (venueId: string) => {
    // SECURITY: Use secure function that applies proper privacy controls
    const { data, error } = await untypedRpc<SecureVenueCheckin[]>('get_secure_venue_checkins', {
      venue_id: venueId,
    });

    if (error) {
      console.error('Error fetching secure venue check-ins:', error);
      return [];
    }

    // Transform the secure data for compatibility
    const checkinArray = Array.isArray(data) ? data : [];
    return checkinArray.map((checkin) => ({
      id: checkin.id,
      venue_id: checkin.venue_id,
      user_id: checkin.user_id,
      checked_in_at: checkin.checked_in_at,
      location_data: checkin.location_data,
      distance_meters: checkin.distance_meters,
      is_public: checkin.is_public,
      can_view_precise_location: checkin.can_view_precise_location,
    }));
  }, []);

  const getUserCheckins = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return [];

    // Use secure function to get user's own check-ins with full access
    const { data, error } = await untypedRpc<SecureVenueCheckin[]>('get_secure_venue_checkins', {
      venue_id: null, // Get all venues
    });

    if (error) {
      console.error('Error fetching user check-ins:', error);
      return [];
    }

    // Get venue details for user's check-ins
    const checkinData = Array.isArray(data) ? data : [];
    const venueIds = [...new Set(checkinData.map((c) => c.venue_id as string))];

    if (venueIds.length === 0) return [];

    const { data: venues, error: venueError } = await supabase
      .from('venues')
      .select('id, name, address, city')
      .in('id', venueIds);

    if (venueError) {
      console.error('Error fetching venue details:', venueError);
      return checkinData;
    }

    // Merge venue data with check-ins
    return checkinData.map((checkin) => ({
      ...checkin,
      venues: venues?.find((v) => v.id === checkin.venue_id) || null,
    }));
  }, []);

  return {
    checkInAtVenue,
    getVenueCheckins,
    getUserCheckins,
    loading,
    MAX_CHECKIN_DISTANCE_METERS,
  };
}
