import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { emailSettingsKey, useEmailSettings } from '@/hooks/useEmailSettings';
import { useUnsavedChanges } from '@/lib/unsavedChanges';
import { CalendarDays, Newspaper, Sparkles } from '@/components/icons';

const topics = [
  ['newsletter', Newspaper],
  ['product_updates', Sparkles],
  ['events', CalendarDays],
] as const;

/**
 * Newsletters and updates. Unlike the notification table above it, this has a
 * button: subscribing sends a confirmation email (double opt-in), so it must be
 * one deliberate action, not a side effect of ticking a box.
 */
export function NewsletterSettings() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const query = useEmailSettings();
  const subscription = query.data?.subscription ?? null;
  const savedTopics = subscription?.topics ?? [];
  const [draft, setDraft] = useState<string[] | null>(null);
  const selected = draft ?? savedTopics;
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const active = Boolean(subscription && subscription.status !== 'unsubscribed');
  const dirty = draft !== null && [...draft].sort().join() !== [...savedTopics].sort().join();
  useUnsavedChanges('newsletters', t('emailPreferences.topics', 'Newsletters and updates'), dirty);

  async function save(unsubscribe = false) {
    setBusy(true);
    try {
      const subscribing = !active;
      const r = await supabase.functions.invoke('email-subscriptions', {
        body: {
          action: subscribing && !unsubscribe ? 'subscribe' : 'preferences',
          topics: selected,
          locale: subscription?.locale ?? i18n.resolvedLanguage?.split('-')[0] ?? 'en',
          consent: true,
          unsubscribe,
        },
      });
      if (r.error) throw r.error;
      if (subscribing && !unsubscribe) setConfirmation(true);
      await queryClient.invalidateQueries({ queryKey: emailSettingsKey(user?.id) });
      setDraft(null);
      toast.success(t('emailPreferences.saved', 'Email preferences saved'));
    } catch {
      toast.error(
        t('emailPreferences.saveError', 'Could not save email preferences. Please retry.'),
      );
    } finally {
      setBusy(false);
    }
  }

  const topicLabels: Record<(typeof topics)[number][0], string> = {
    newsletter: t('settings.email.topics.newsletter', 'Newsletter'),
    product_updates: t('settings.email.topics.productUpdates', 'Product updates'),
    events: t('settings.email.topics.events', 'Event updates'),
  };

  return (
    <section
      aria-labelledby="newsletter-heading"
      className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft"
    >
      <h3 id="newsletter-heading" className="flex items-center gap-2.5 font-semibold">
        <Newspaper size={18} aria-hidden className="shrink-0 text-muted-foreground" />
        {t('emailPreferences.topics', 'Newsletters and updates')}
      </h3>
      {query.isLoading ? (
        <p role="status">{t('emailPreferences.loading', 'Loading email preferences…')}</p>
      ) : query.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p>{t('emailPreferences.loadError', 'Email preferences could not load.')}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            {t('common.retry', 'Retry')}
          </Button>
        </div>
      ) : (
        <>
          <fieldset disabled={busy} className="divide-y divide-border">
            <legend className="sr-only">
              {t('emailPreferences.topics', 'Newsletters and updates')}
            </legend>
            {topics.map(([value, Icon]) => (
              <div key={value} className="flex min-h-12 items-center gap-2.5 py-1">
                <Icon size={18} aria-hidden className="shrink-0 text-muted-foreground" />
                <Label
                  htmlFor={`email-topic-${value}`}
                  className="flex-1 cursor-pointer text-sm font-normal"
                >
                  {topicLabels[value]}
                </Label>
                <input
                  id={`email-topic-${value}`}
                  type="checkbox"
                  className="size-5 shrink-0 cursor-pointer accent-foreground"
                  checked={selected.includes(value)}
                  onChange={(e) =>
                    setDraft(
                      e.target.checked ? [...selected, value] : selected.filter((x) => x !== value),
                    )
                  }
                />
              </div>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">
            {t(
              'emailPreferences.availability',
              'Newsletter delivery is not available yet. You can confirm your subscription and save your choices now.',
            )}
          </p>
          {(confirmation || subscription?.status === 'pending') && (
            <p role="status" className="text-sm">
              {t(
                'emailPreferences.confirm',
                'Check your inbox and confirm your subscription. Unconfirmed subscriptions receive no newsletters.',
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || (active ? !dirty : selected.length === 0)}
              onClick={() => void save()}
            >
              {busy
                ? t('common.saving', 'Saving…')
                : active
                  ? t('emailPreferences.save', 'Save email preferences')
                  : t('emailPreferences.subscribe', 'Request email subscription')}
            </Button>
            {active && (
              <Button variant="outline" disabled={busy} onClick={() => void save(true)}>
                {t('emailPreferences.unsubscribe', 'Unsubscribe from updates')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
