import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { DiscreetModePrompt } from '@/components/safety/DiscreetModePrompt';
import { Bell, BellOff, Moon } from '@/components/icons';
import { useInboxPreferences, type InboxPreferences } from '@/hooks/useInboxPreferences';
import { usePushSubscription } from '@/hooks/usePushSubscription';
import { useProfile } from '@/hooks/useProfile';
import { useEmailDelivery, type EmailDelivery } from '@/hooks/useEmailSettings';

type Channel = 'inbox' | 'push' | 'email';

interface Cell {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  /** Accessible name of the checkbox. */
  label: string;
  /** Shown but not changeable (e.g. reminders that come with push itself). */
  fixed?: boolean;
}

interface Row {
  id: string;
  label: string;
  hint?: string;
  cells: Partial<Record<Channel, Cell>>;
}

interface Group {
  id: string;
  title: string;
  rows: Row[];
}

type OperationalTopic =
  | 'event_updates'
  | 'trip_updates'
  | 'group_invitations'
  | 'group_requests'
  | 'group_comments'
  | 'community_comments'
  | 'business_updates'
  | 'contributions'
  | 'payments';

/**
 * Settings → Notifications: one table of what reaches you, by event and channel.
 *
 * Every cell is a setting that existed before the table (inbox post switches,
 * push on this device, activity emails); an empty cell is a channel that has no
 * setting for that event. Every box saves when it changes.
 */
export function NotificationsGrid() {
  const { t } = useTranslation();
  const inbox = useInboxPreferences();
  const push = usePushSubscription();
  const { profile, updateProfile } = useProfile();
  const email = useEmailDelivery();
  const d = email.delivery;
  const dmPush = Boolean((profile as { dm_push_enabled?: boolean } | null)?.dm_push_enabled);
  const discreet =
    (profile?.privacy_settings as Record<string, unknown> | null | undefined)
      ?.discreet_notifications === true;

  const channels: Channel[] = push.supported ? ['inbox', 'push', 'email'] : ['inbox', 'email'];
  const channelName: Record<Channel, string> = {
    inbox: t('settings.notifications.channels.inbox', 'Inbox'),
    push: t('settings.notifications.channels.push', 'This device'),
    email: t('settings.notifications.channels.email', 'Email'),
  };
  const cellLabel = (event: string, channel: Channel) =>
    t('settings.notifications.cellLabel', {
      defaultValue: '{{event}}: {{channel}}',
      event,
      channel: channelName[channel],
    });

  const inboxCell = (field: keyof InboxPreferences, event: string): Cell => ({
    checked: inbox.preferences[field],
    onChange: (next) => inbox.setPreference({ [field]: next }),
    label: cellLabel(event, 'inbox'),
  });
  const emailCell = (field: keyof EmailDelivery, label: string): Cell => ({
    checked: Boolean(d[field]),
    onChange: (next) => email.change({ [field]: next }),
    label,
  });
  const topicCell = (topic: OperationalTopic, label: string): Cell => ({
    checked: d.operational_topics.includes(topic),
    onChange: (on) =>
      email.change({
        operational_topics: on
          ? [...d.operational_topics, topic]
          : d.operational_topics.filter((x) => x !== topic),
      }),
    label,
  });

  const messages = t('settings.notifications.rows.messages', 'New messages');
  const reminders = t(
    'settings.notifications.rows.reminders',
    'Reservation and document reminders',
  );
  const likes = t('settings.inbox.likes.title', 'Likes on my posts');
  const comments = t('settings.inbox.comments.title', 'Comments on my posts');
  const mentions = t('settings.inbox.mentions.title', 'Mentions and replies');

  const groups: Group[] = [
    {
      id: 'messages',
      title: t('emailPreferences.groups.messages', 'Messages'),
      rows: [
        {
          id: 'messages',
          label: messages,
          hint: t(
            'settings.notifications.rows.messagesHint',
            'Email is one daily digest of unread messages.',
          ),
          cells: {
            push: {
              checked: dmPush,
              onChange: (next) =>
                void updateProfile({ dm_push_enabled: next } as unknown as Parameters<
                  typeof updateProfile
                >[0]),
              label: cellLabel(messages, 'push'),
            },
            email: emailCell(
              'dm_digest_enabled',
              t('emailPreferences.dmDigest', 'Email me a daily unread-message digest'),
            ),
          },
        },
      ],
    },
    {
      id: 'trips',
      title: t('emailPreferences.groups.trips', 'Trips & events'),
      rows: [
        {
          id: 'reminders',
          label: reminders,
          hint: t(
            'settings.push.body',
            'Get a browser notification 30 minutes before each reservation, and again when passport or visa dates get close.',
          ),
          cells: {
            push: { checked: push.subscribed, fixed: true, label: cellLabel(reminders, 'push') },
          },
        },
        {
          id: 'trip-invites',
          label: t('settings.notifications.rows.tripInvites', 'Trip invitations'),
          cells: {
            email: emailCell(
              'trip_invites_enabled',
              t('emailPreferences.tripInvites', 'Email me when I receive a trip invitation'),
            ),
          },
        },
        {
          id: 'trip-updates',
          label: t('settings.notifications.rows.tripUpdates', 'Changes to my trips'),
          cells: {
            email: topicCell(
              'trip_updates',
              t(
                'emailPreferences.operational.trip_updates',
                'Email me schedule changes and UTC next-day reminders for my trips',
              ),
            ),
          },
        },
        {
          id: 'event-updates',
          label: t('settings.notifications.rows.eventUpdates', 'Changes to events I joined'),
          cells: {
            email: topicCell(
              'event_updates',
              t(
                'emailPreferences.operational.event_updates',
                'Email me schedule changes and reminders for events I joined',
              ),
            ),
          },
        },
      ],
    },
    {
      id: 'posts',
      title: t('settings.notifications.groups.posts', 'Your posts'),
      rows: [
        { id: 'likes', label: likes, cells: { inbox: inboxCell('post_likes', likes) } },
        { id: 'comments', label: comments, cells: { inbox: inboxCell('post_comments', comments) } },
        { id: 'mentions', label: mentions, cells: { inbox: inboxCell('post_mentions', mentions) } },
      ],
    },
    {
      id: 'community',
      title: t('emailPreferences.groups.community', 'Groups & community'),
      rows: [
        {
          id: 'group-mentions',
          label: t('settings.notifications.rows.groupMentions', 'Mentioned in a group post'),
          cells: {
            email: emailCell(
              'group_mentions_enabled',
              t('emailPreferences.groupMentions', 'Email me when I am mentioned in a group post'),
            ),
          },
        },
        {
          id: 'group-comments',
          label: t('settings.notifications.rows.groupComments', 'Replies in my groups'),
          cells: {
            email: topicCell(
              'group_comments',
              t(
                'emailPreferences.operational.group_comments',
                'Email me mentions and replies in my groups',
              ),
            ),
          },
        },
        {
          id: 'community-comments',
          label: t('settings.notifications.rows.communityComments', 'Replies in the community'),
          cells: {
            email: topicCell(
              'community_comments',
              t(
                'emailPreferences.operational.community_comments',
                'Email me mentions and replies in the community',
              ),
            ),
          },
        },
        {
          id: 'group-invitations',
          label: t('settings.notifications.rows.groupInvitations', 'Group invitations'),
          cells: {
            email: topicCell(
              'group_invitations',
              t(
                'emailPreferences.operational.group_invitations',
                'Email me when I receive a group invitation',
              ),
            ),
          },
        },
        {
          id: 'group-requests',
          label: t('settings.notifications.rows.groupRequests', 'Answers to my join requests'),
          cells: {
            email: topicCell(
              'group_requests',
              t(
                'emailPreferences.operational.group_requests',
                'Email me the outcome of my group join requests',
              ),
            ),
          },
        },
      ],
    },
    {
      id: 'account',
      title: t('emailPreferences.groups.account', 'Your account'),
      rows: [
        {
          id: 'business',
          label: t('settings.notifications.rows.business', 'Businesses I represent'),
          cells: {
            email: topicCell(
              'business_updates',
              t(
                'emailPreferences.operational.business_updates',
                'Email me claim and service updates for businesses I represent',
              ),
            ),
          },
        },
        {
          id: 'contributions',
          label: t('settings.notifications.rows.contributions', 'Decisions on my contributions'),
          cells: {
            email: topicCell(
              'contributions',
              t(
                'emailPreferences.operational.contributions',
                'Email me decisions on my contributions',
              ),
            ),
          },
        },
        {
          id: 'payments',
          label: t('settings.notifications.rows.payments', 'Payment confirmations'),
          cells: {
            email: topicCell(
              'payments',
              t(
                'emailPreferences.operational.payments',
                'Email me when a verified payment confirmation is ready',
              ),
            ),
          },
        },
      ],
    },
  ];

  const disabledFor = (channel: Channel): boolean =>
    channel === 'inbox'
      ? inbox.isLoading
      : channel === 'push'
        ? !push.subscribed || push.pending
        : email.isLoading || email.isError;

  const quietInvalid = d.quiet_hours_enabled && d.quiet_start === d.quiet_end;

  return (
    <>
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          {/* Safety net for very narrow screens and long words: scroll the table, not the page. */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">
                {t('settings.notifications.caption', 'Notifications by event and channel')}
              </caption>
              <thead>
                <tr>
                  <td />
                  {channels.map((c) => (
                    <th
                      key={c}
                      scope="col"
                      className="w-14 px-1 pb-2 text-center align-bottom text-2xs font-bold uppercase tracking-wide text-muted-foreground sm:w-20"
                    >
                      {channelName[c]}
                    </th>
                  ))}
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.id}>
                  <tr>
                    <th
                      scope="rowgroup"
                      colSpan={channels.length + 1}
                      className="pb-1 pt-4 text-left font-semibold"
                    >
                      {group.title}
                    </th>
                  </tr>
                  {group.rows.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <th
                        scope="row"
                        className="hyphens-auto break-words py-2 pr-2 text-left font-normal"
                      >
                        <span className="block">{row.label}</span>
                        {row.hint && (
                          <span className="block text-13 text-muted-foreground">{row.hint}</span>
                        )}
                      </th>
                      {channels.map((channel) => {
                        const cell = row.cells[channel];
                        return (
                          <td key={channel} className="px-1 py-2 text-center">
                            {cell ? (
                              <input
                                type="checkbox"
                                className="size-5 cursor-pointer accent-foreground disabled:cursor-not-allowed"
                                aria-label={cell.label}
                                checked={cell.checked}
                                disabled={cell.fixed || disabledFor(channel)}
                                onChange={(e) => cell.onChange?.(e.target.checked)}
                              />
                            ) : (
                              <span className="text-muted-foreground" aria-hidden>
                                –
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>

          <SaveLine
            inboxError={Boolean(inbox.error)}
            status={email.status}
            loadError={email.isError}
            onReload={email.reload}
          />

          <p className="text-xs text-muted-foreground">
            {t(
              'emailPreferences.activityBudget',
              'All optional activity emails share a limit of one email per UTC day. Essential account emails remain available.',
            )}{' '}
            {t(
              'emailPreferences.dmPrivacy',
              'Push notifications are controlled separately. Message text, group names and trip details stay in the app.',
            )}
          </p>
        </CardContent>
      </Card>

      {push.supported && (
        <Card>
          <CardContent className="flex flex-col gap-4 pt-6">
            <div className="flex items-start gap-4">
              {push.subscribed ? (
                <Bell size={18} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
              ) : (
                <BellOff size={18} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  {t('settings.push.title', 'Push notifications on this device')}
                </p>
                <p className="text-sm text-muted-foreground">
                  {push.subscribed
                    ? t('settings.notifications.push.on', 'On. Choose what comes through above.')
                    : t(
                        'settings.notifications.push.off',
                        'Off. Turn it on to use the This device column.',
                      )}
                </p>
                {push.error && <p className="mt-2 text-13 text-destructive">{push.error}</p>}
              </div>
              <Button
                variant={push.subscribed ? 'outline' : 'default'}
                size="sm"
                onClick={push.subscribed ? push.unsubscribe : push.subscribe}
                disabled={push.pending}
              >
                {push.subscribed
                  ? t('settings.push.turnOff', 'Turn off')
                  : t('settings.push.turnOn', 'Turn on')}
              </Button>
            </div>
            {push.subscribed && (
              <DiscreetModePrompt
                mode="link"
                reason={t('safety.discreetPrompt.pushReason', {
                  defaultValue:
                    'Notifications now show who wrote and what they said, on a screen others may see.',
                })}
              />
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <label className="flex min-h-12 items-center gap-2.5" htmlFor="email-quiet-hours">
            <Moon size={18} aria-hidden className="shrink-0 text-muted-foreground" />
            <span className="flex-1 text-sm">
              {t('emailPreferences.quietHours', 'Hold activity emails during quiet hours')}
            </span>
            <input
              id="email-quiet-hours"
              type="checkbox"
              className="size-5 shrink-0 cursor-pointer accent-foreground"
              checked={d.quiet_hours_enabled}
              disabled={disabledFor('email')}
              onChange={(e) => email.change({ quiet_hours_enabled: e.target.checked })}
            />
          </label>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <TimezoneField
              key={d.timezone}
              value={d.timezone}
              disabled={disabledFor('email')}
              onCommit={(timezone) => email.change({ timezone })}
            />
            {(['quiet_start', 'quiet_end'] as const).map((field) => (
              <div key={field} className="flex flex-col gap-2">
                <Label htmlFor={`email-${field}`}>
                  {field === 'quiet_start'
                    ? t('emailPreferences.quietStart', 'Quiet hours start')
                    : t('emailPreferences.quietEnd', 'Quiet hours end')}
                </Label>
                <select
                  id={`email-${field}`}
                  disabled={!d.quiet_hours_enabled || disabledFor('email')}
                  className="h-10 w-full rounded-element border border-input bg-background px-4 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:text-sm"
                  value={d[field]}
                  onChange={(e) => email.change({ [field]: Number(e.target.value) })}
                >
                  {Array.from({ length: 24 }, (_, hour) => (
                    <option key={hour} value={hour}>
                      {String(hour).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          {quietInvalid && (
            <p className="text-13 text-destructive" role="alert">
              {t(
                'settings.notifications.quietInvalid',
                'Quiet hours need different start and end times. Not saved yet.',
              )}
            </p>
          )}
          <p className="text-13 text-muted-foreground">
            {discreet
              ? t('settings.privacy.discreetStatus.on', 'Discreet notifications are on.')
              : t('settings.privacy.discreetStatus.off', 'Discreet notifications are off.')}{' '}
            <LocalizedLink to="/settings/security" className="underline underline-offset-4">
              {t('settings.privacy.discreetStatus.change', 'Change in Sign-in & security')}
            </LocalizedLink>
          </p>
        </CardContent>
      </Card>
    </>
  );
}

/** Time zone is typed, so it saves when the field is left, not on every key. */
function TimezoneField({
  value,
  disabled,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  onCommit: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(value);
  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) onCommit(next);
  };
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="email-timezone">{t('emailPreferences.timezone', 'Time zone')}</Label>
      <input
        id="email-timezone"
        className="h-10 w-full rounded-element border border-input bg-background px-4 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
        value={draft}
        maxLength={100}
        placeholder="Europe/Zurich"
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
    </div>
  );
}

function SaveLine({
  inboxError,
  status,
  loadError,
  onReload,
}: {
  inboxError: boolean;
  status: ReturnType<typeof useEmailDelivery>['status'];
  loadError: boolean;
  onReload: () => void;
}): ReactNode {
  const { t } = useTranslation();
  if (loadError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-4 text-13">
        <span>
          {t(
            'settings.notifications.emailLoadError',
            'Email settings could not load, so the Email column is off for now.',
          )}
        </span>
        <Button variant="outline" size="sm" onClick={onReload}>
          {t('common.retry', 'Retry')}
        </Button>
      </div>
    );
  }
  if (status === 'conflict') {
    return (
      <p role="alert" className="text-13">
        {t(
          'settings.notifications.conflict',
          'Your email settings changed in another session. They are reloaded; make your change again.',
        )}
      </p>
    );
  }
  if (inboxError || status === 'error') {
    return (
      <p role="alert" className="text-13 text-destructive">
        {t('settings.inbox.error', 'That change did not save. Try again.')}
      </p>
    );
  }
  return (
    <p role="status" aria-live="polite" className="min-h-5 text-13 text-muted-foreground">
      {status === 'saving'
        ? t('common.saving', 'Saving…')
        : status === 'saved'
          ? t('settings.notifications.saved', 'Saved.')
          : ''}
    </p>
  );
}
