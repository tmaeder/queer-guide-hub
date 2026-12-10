import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useProfile, profileQueryKey, type Profile } from '@/hooks/useProfile';
import { isSupportedLocale } from '@/i18n/languages';
import { useLocaleChoice, setLocaleChoice } from '@/i18n/localeChoice';

type Prefs = Record<string, unknown>;

/**
 * Keeps the chosen site language and `profiles.preferences.locale` in step.
 * Signing in applies the account's language on this device; a later pick in the
 * switcher is saved to the account. Same storage and write shape as the
 * currency preference in useCurrency, so no column or grant is needed.
 */
export function AccountLocaleSync(): null {
  const { user } = useAuth();
  const { profile } = useProfile();
  const queryClient = useQueryClient();
  const choice = useLocaleChoice();
  const seededFor = useRef<string | null>(null);

  useEffect(() => {
    if (!user || !profile) return;

    const prefs = (profile.preferences as Prefs | null) ?? {};
    const saved = typeof prefs.locale === 'string' ? prefs.locale : null;

    // First profile load for this account: the account's language wins.
    if (seededFor.current !== user.id) {
      seededFor.current = user.id;
      if (saved && isSupportedLocale(saved)) {
        if (saved !== choice) setLocaleChoice(saved);
        return;
      }
    }

    if (!choice || choice === saved) return;
    const nextPrefs = { ...prefs, locale: choice };
    supabase
      .from('profiles')
      .update({ preferences: nextPrefs })
      .eq('user_id', user.id)
      .then(({ error }) => {
        if (error) return;
        queryClient.setQueryData<Profile | null>(profileQueryKey(user.id), (cached) =>
          cached ? { ...cached, preferences: nextPrefs } : cached,
        );
      });
  }, [user, profile, choice, queryClient]);

  return null;
}
