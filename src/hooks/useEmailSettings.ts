import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';

export interface EmailSubscription {
  status: string;
  topics: string[];
  locale: string;
}

export interface EmailDelivery {
  dm_digest_enabled: boolean;
  group_mentions_enabled: boolean;
  trip_invites_enabled: boolean;
  operational_topics: string[];
  timezone: string;
  quiet_hours_enabled: boolean;
  quiet_start: number;
  quiet_end: number;
  /** Optimistic-concurrency version; the server rejects a save carrying a stale one (409). */
  version: number;
}

export const DEFAULT_EMAIL_DELIVERY: EmailDelivery = {
  dm_digest_enabled: false,
  group_mentions_enabled: false,
  trip_invites_enabled: false,
  operational_topics: [],
  timezone: 'Etc/UTC',
  quiet_hours_enabled: false,
  quiet_start: 22,
  quiet_end: 8,
  version: 0,
};

export interface EmailSettings {
  subscription: EmailSubscription | null;
  delivery: EmailDelivery;
}

export const emailSettingsKey = (userId: string | undefined) =>
  ['email-subscriptions', userId] as const;

/** The member's newsletter subscription and activity-email settings, in one GET. */
export function useEmailSettings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: emailSettingsKey(user?.id),
    enabled: !!user,
    retry: false,
    queryFn: async (): Promise<EmailSettings> => {
      const r = await supabase.functions.invoke('email-subscriptions', { method: 'GET' });
      if (r.error) throw r.error;
      return {
        subscription: r.data?.subscription ?? null,
        delivery: { ...DEFAULT_EMAIL_DELIVERY, ...(r.data?.delivery_preferences ?? {}) },
      };
    },
  });
}

/** A delivery the server will accept: a time zone, and quiet hours that are not empty. */
export function deliveryIsValid(d: EmailDelivery): boolean {
  return Boolean(d.timezone.trim()) && !(d.quiet_hours_enabled && d.quiet_start === d.quiet_end);
}

export type DeliverySaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

/**
 * Activity-email settings that save as soon as they change.
 *
 * Saves run one at a time: each needs the version the previous one returned,
 * so two quick clicks must not race. A change made while a save is running is
 * sent right after it, with the latest values. A failed save puts the switches
 * back to what the server has; a conflict (changed in another session) reloads.
 */
export function useEmailDelivery() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const query = useEmailSettings();
  const [delivery, setDelivery] = useState<EmailDelivery>(DEFAULT_EMAIL_DELIVERY);
  const [status, setStatus] = useState<DeliverySaveStatus>('idle');
  const latest = useRef<EmailDelivery>(DEFAULT_EMAIL_DELIVERY);
  const confirmed = useRef<EmailDelivery>(DEFAULT_EMAIL_DELIVERY);
  const running = useRef(false);
  const queued = useRef(false);

  const serverDelivery = query.data?.delivery;
  useEffect(() => {
    // Take the server's values whenever they arrive, unless a save is in flight.
    if (!serverDelivery || running.current) return;
    latest.current = serverDelivery;
    confirmed.current = serverDelivery;
    setDelivery(serverDelivery);
  }, [serverDelivery]);

  const run = async () => {
    if (running.current) {
      queued.current = true;
      return;
    }
    running.current = true;
    setStatus('saving');
    try {
      do {
        queued.current = false;
        const body = { ...latest.current, version: confirmed.current.version };
        const r = await supabase.functions.invoke('email-subscriptions', {
          body: { action: 'delivery_preferences', ...body },
        });
        if (r.error) {
          if ((r.error as { context?: { status?: number } }).context?.status === 409) {
            running.current = false;
            setStatus('conflict');
            await queryClient.invalidateQueries({ queryKey: emailSettingsKey(user?.id) });
            return;
          }
          throw r.error;
        }
        const saved = { ...DEFAULT_EMAIL_DELIVERY, ...r.data?.delivery_preferences };
        confirmed.current = saved;
        queryClient.setQueryData<EmailSettings>(emailSettingsKey(user?.id), (old) => ({
          subscription: old?.subscription ?? null,
          delivery: saved,
        }));
        if (!queued.current) {
          latest.current = saved;
          setDelivery(saved);
        }
      } while (queued.current);
      setStatus('saved');
    } catch {
      latest.current = confirmed.current;
      setDelivery(confirmed.current);
      setStatus('error');
    } finally {
      running.current = false;
    }
  };

  /** Change one or more fields; saves now if the result is valid. */
  const change = (patch: Partial<EmailDelivery>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDelivery(next);
    if (deliveryIsValid(next)) void run();
  };

  return {
    delivery,
    status,
    change,
    isLoading: query.isLoading,
    isError: query.isError,
    reload: () => void query.refetch(),
  };
}
