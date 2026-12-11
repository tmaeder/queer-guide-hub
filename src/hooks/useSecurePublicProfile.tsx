import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

interface PublicProfileData {
  id: string;
  user_id: string;
  display_name?: string;
  username?: string;
  bio?: string;
  avatar_url?: string;
  created_at: string;
  is_business?: boolean;
  location?: string;
  pronouns?: string;
  website?: string;
  social_links?: Record<string, unknown>;
  social_accounts?: unknown;
  interests?: string[];
  occupation?: string;
  education?: string;
  privacy_settings?: Record<string, unknown>;
  verified_identity?: boolean;
  age_range?: string;
  /** Whole years; only present when the member opted in (privacy_settings.age_visibility). */
  age?: number;
  phone?: string;
  gender_identity?: string;
  sexual_orientation?: string;
  current_relationship_status?: string;
  profile_visibility?: string;
  locked?: boolean;
}

export function useSecurePublicProfile(targetUserId?: string) {
  const { user } = useAuth();
  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSecureProfile = async (userId?: string) => {
    if (!userId) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // If viewing own profile, get full data via the SECURITY DEFINER self-read —
      // `authenticated` holds only a narrow column allowlist on `profiles`. Other users
      // already go through get_public_profile_safe below, which applies the four-tier
      // visibility model.
      if (user?.id === userId) {
        const { data, error } = await supabase.rpc('get_my_profile').maybeSingle();

        if (error) {
          console.error('Error fetching own profile:', error);
          setError(error.message);
          return;
        }

        setProfile(data as PublicProfileData);
        return;
      }

      // For public profiles, use the secure function
      const { data, error } = await supabase.rpc('get_public_profile_safe', {
        target_user_id: userId,
      });

      if (error) {
        console.error('Error fetching public profile:', error);
        setError(error.message);
        return;
      }

      // If no data returned, user might not have public profile or doesn't exist
      if (!data) {
        setProfile(null);
        return;
      }

      setProfile(data as unknown as PublicProfileData);
    } catch (err) {
      console.error('Unexpected error fetching profile:', err);
      setError('Failed to load profile data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    fetchSecureProfile(targetUserId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchSecureProfile defined above, re-run on user/targetUserId change
  }, [user, targetUserId]);

  const canViewSensitiveField = (fieldName: string) => {
    if (!profile || !user) return false;

    // Users can always see their own data
    if (profile.user_id === user.id) return true;

    // Check privacy settings for the specific field
    const privacyField = `${fieldName}_public`;
    return profile.privacy_settings?.[privacyField] === true;
  };

  return {
    profile,
    loading,
    error,
    canViewSensitiveField,
    refetchProfile: () => fetchSecureProfile(targetUserId),
    isOwnProfile: user?.id === targetUserId,
  };
}
