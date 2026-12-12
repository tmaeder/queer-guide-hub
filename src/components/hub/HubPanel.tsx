import { useCallback, useEffect, useId, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { HUB_MODULES, type HubModuleId } from '@/config/hubModules';
import { MessagesPeek } from '@/components/notifications/MessagesPeek';
import { SafetyNotices, SignalPanel } from '@/components/notifications/SignalPanel';
import { useInboxUnreadCounts } from '@/hooks/useInboxFeed';
import { usePlansBadge } from '@/hooks/usePlansBadge';
import { Bell, MessageCircle, MessageSquarePlus, type LucideIcon } from '@/components/icons';
import { cn } from '@/lib/utils';
import { ContributePanel } from './ContributePanel';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { FeedPeek, FriendsPeek, NextMissionRow, PlansPeek, SavedPeek } from './HubPeeks';

/** Today is not a tab (it is the /hub page itself) and neither is Progress
 *  (its next mission sits in Alerts). */
type SectionId = Exclude<HubModuleId, 'overview' | 'progress'>;
export type HubTabId = 'messages' | 'alerts' | SectionId | 'contribute';
type TabId = HubTabId;
const SECTIONS = HUB_MODULES.filter(
  (m): m is (typeof HUB_MODULES)[number] & { id: SectionId } =>
    m.id !== 'overview' && m.id !== 'progress',
);

const SECTION_PEEK: Record<
  SectionId,
  ComponentType<{ onNavigate: () => void; openLabel: string }>
> = {
  plans: PlansPeek,
  saved: SavedPeek,
  friends: FriendsPeek,
  feed: FeedPeek,
  listings: ListingsPeek,
};

function ListingsPeek({ onNavigate, openLabel }: { onNavigate: () => void; openLabel: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4 p-4">
      <p>
        {t(
          'ownership.intro',
          'Manage listings after ownership verification. Open a listing and choose “Claim or manage listing” to request access.',
        )}
      </p>
      <LocalizedLink className="font-semibold underline" to="/hub/listings" onClick={onNavigate}>
        {openLabel}
      </LocalizedLink>
    </div>
  );
}

/**
 * The Hub menu's tabs: Messages, Alerts, then the Hub sections (Today excepted), each showing
 * its own latest items and a link to the full page. A safety notice pins above
 * them. Always opens on Messages. Only the selected tab mounts, so one section fetches
 * at a time.
 */
export function HubPanel({
  onNavigate,
  onFocusChange,
}: {
  onNavigate: () => void;
  /** A Contribute form is open: the menu hides the tabs and the status row. */
  onFocusChange?: (focused: boolean) => void;
}) {
  const [focused, setFocused] = useState(false);
  const setFocus = useCallback(
    (f: boolean) => {
      setFocused(f);
      onFocusChange?.(f);
    },
    [onFocusChange],
  );
  const { t } = useTranslation();
  const counts = useInboxUnreadCounts();
  // Counts only reservations the user has not seen yet, so the badge clears
  // once the Plans tab is opened (the Alerts badge clears in SignalPanel).
  const { count: tripCount, acknowledge: acknowledgePlans } = usePlansBadge();
  const alertCount = counts.alerts;
  const messageCount = Math.max(counts.all - counts.alerts, 0);
  // Always opens on Messages; the badges on the other tabs say where else to look.
  const [tab, setTab] = useState<TabId>('messages');
  const idBase = useId();
  useEffect(() => {
    if (tab === 'plans' && tripCount > 0) acknowledgePlans();
  }, [tab, tripCount, acknowledgePlans]);

  const tabs: { id: TabId; label: string; icon: LucideIcon; count: number }[] = [
    {
      id: 'messages',
      label: t('inbox.tabs.messages', 'Messages'),
      icon: MessageCircle,
      count: messageCount,
    },
    { id: 'alerts', label: t('inbox.tabs.alerts', 'Alerts'), icon: Bell, count: alertCount },
    ...SECTIONS.map((m) => ({
      id: m.id as TabId,
      label: t(m.labelKey, m.defaultLabel),
      icon: m.icon,
      count: m.id === 'plans' ? tripCount : 0,
    })),
    {
      id: 'contribute',
      label: t('header.contribute', 'Contribute'),
      icon: MessageSquarePlus,
      count: 0,
    },
  ];
  const label = (id: TabId) => tabs.find((x) => x.id === id)?.label ?? '';

  let panel;
  if (tab === 'messages') panel = <MessagesPeek onNavigate={onNavigate} />;
  else if (tab === 'alerts')
    panel = (
      <SignalPanel
        embedded
        onNavigate={onNavigate}
        extra={<NextMissionRow onNavigate={onNavigate} />}
      />
    );
  else if (tab === 'contribute')
    panel = <ContributePanel onNavigate={onNavigate} onFocusChange={setFocus} />;
  else {
    const Peek = SECTION_PEEK[tab];
    panel = <Peek onNavigate={onNavigate} openLabel={label(tab)} />;
  }

  return (
    <>
      {/* Reserves space only when a safety notice is actually showing. */}
      <div className="pt-4 empty:hidden">
        <SafetyNotices />
      </div>
      {/* Six equal tabs, icon over label, all visible at once: no sideways
          scrolling. Labels truncate on the narrowest phones; the icon carries
          the meaning and the full label stays the accessible name. */}
      {!focused && (
        <div
          role="tablist"
          aria-label={t('header.mobileNav.hub', 'Hub')}
          className="@container grid grid-cols-4 p-1.5 sm:grid-cols-8"
        >
          {tabs.map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`${idBase}-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`${idBase}-panel-${id}`}
              title={label}
              onClick={() => setTab(id)}
              className={cn(
                'flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-element transition-colors',
                tab === id
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:bg-surface-container-high hover:text-foreground',
              )}
            >
              <span className="relative flex">
                <Icon size={18} aria-hidden />
                {count > 0 && (
                  <span
                    aria-hidden
                    className="absolute -end-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-track-pink px-1 text-2xs font-bold leading-none text-track-ring"
                  >
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </span>
              <span className="w-full truncate text-center text-3xs font-bold leading-tight tracking-tight @[24rem]:text-2xs @[28rem]:text-xs">
                {label}
              </span>
              {count > 0 && <span className="sr-only">, {count}</span>}
            </button>
          ))}
        </div>
      )}
      <div role="tabpanel" id={`${idBase}-panel-${tab}`} aria-labelledby={`${idBase}-tab-${tab}`}>
        {panel}
      </div>
    </>
  );
}
