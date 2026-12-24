import { useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { NavSheetTile } from '@/components/layout/bottom-nav/BottomNavSheet';
import { getActiveHubModule, HUB_MENU_TAB_SECTIONS, HUB_MODULES } from '@/config/hubModules';
import { ArrowRight, Camera, ChevronRight, MapPin, Sparkles } from '@/components/icons';
import { StatusEditor } from '@/components/status/StatusEditor';
import { GoLiveSwitch } from '@/components/people/GoLiveSwitch';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  HEADER_MENU_CLASS,
  HEADER_MENU_PROPS,
  HEADER_TRIGGER_CLASS,
  HEADER_MENU_ANCHOR,
} from '@/components/layout/headerMenu';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { useNearMe } from '@/hooks/useNearMe';
import { useInboxRealtime, useInboxUnreadCounts } from '@/hooks/useInboxFeed';
import { useOnlineFriendIds } from '@/hooks/useFriendIds';
import { HubPanel } from './HubPanel';

/** Three tiles per row; a short last row stretches to fill (no holes). */
function tileSpan(i: number, n: number) {
  const rem = n % 3;
  if (rem === 0 || i < n - rem) return 'col-span-2';
  return rem === 2 ? 'col-span-3' : 'col-span-6';
}

/**
 * Signed-out visitors get plain section links: the previews need an account,
 * and each section page shows its own sign-in gate.
 */
function HubSectionLinks({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const activeModule = getActiveHubModule(useLocation().pathname);
  return (
    <nav aria-label={t('hub.nav', 'Hub sections')} className="grid min-w-0 grid-cols-6 gap-1.5">
      {HUB_MODULES.map((module, i) => (
        <div key={module.id} className={tileSpan(i, HUB_MODULES.length)}>
          <NavSheetTile
            variant="tile"
            to={module.path}
            icon={module.icon}
            label={t(module.labelKey, module.defaultLabel)}
            active={module === activeModule}
            onClick={onNavigate}
          />
        </div>
      ))}
    </nav>
  );
}

/** Hub sections that are not tabs: one tap to their page. Today is excluded
 *  (the popover header and the dock already lead there). */
const LINK_SECTIONS = HUB_MODULES.filter(
  (m) => m.id !== 'overview' && !(HUB_MENU_TAB_SECTIONS as readonly string[]).includes(m.id),
);

/**
 * The Hub menu: your status, then tabs for Messages, Alerts, Plans and Friends
 * (each showing its own items), links to the other Hub sections, and the
 * photo-scan shortcut. One body for the phone sheet (dock → Hub) and the
 * desktop header popover.
 */
export function HubMenuBody({
  onNavigate,
  besideClose = false,
}: {
  onNavigate: () => void;
  /** Phone sheet: no visible title, so the status row shares the close button's row. */
  besideClose?: boolean;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { profile } = useProfile();
  const activeModule = getActiveHubModule(useLocation().pathname);
  const [statusOpen, setStatusOpen] = useState(false);
  const { supported: nearMeSupported, liveStatus } = useNearMe();
  const isLive = !!liveStatus;
  const vibe = profile as { vibe_emoji?: string | null; vibe_text?: string | null } | null;
  const vibeLabel = vibe?.vibe_text
    ? `${vibe.vibe_emoji ?? '✨'} ${vibe.vibe_text}`
    : t('chat.vibe.title', 'Your vibe');

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Status: one button that says how you feel and whether you're visible
          nearby; it opens one panel with both controls. Always first. */}
      {user && (
        <div className={cn('flex flex-col gap-1.5', besideClose && '-mt-12')}>
          <button
            type="button"
            onClick={() => setStatusOpen((open) => !open)}
            aria-expanded={statusOpen}
            title={t('hub.vibeHint', 'How you feel and what you’re here for')}
            className={cn(
              'flex min-h-11 min-w-0 items-center gap-2 rounded-element bg-muted px-2.5 text-left hover:bg-surface-container-high',
              besideClose && 'me-12',
            )}
          >
            <Sparkles size={16} aria-hidden className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-13 font-bold">{vibeLabel}</span>
            {nearMeSupported && (
              <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-muted-foreground">
                <MapPin size={14} aria-hidden />
                {isLive ? t('hub.status.visible', 'Visible') : t('hub.status.hidden', 'Hidden')}
              </span>
            )}
            <ChevronRight
              size={16}
              aria-hidden
              className={cn(
                'shrink-0 text-muted-foreground transition-transform',
                statusOpen && 'rotate-90',
              )}
            />
          </button>
          {statusOpen && (
            <div className="flex flex-col gap-4 rounded-container bg-muted p-4">
              <GoLiveSwitch />
              <StatusEditor onDone={() => setStatusOpen(false)} />
            </div>
          )}
        </div>
      )}
      {user ? (
        <>
          <section
            aria-label={t('header.mobileNav.hub', 'Hub')}
            className="overflow-hidden rounded-container bg-muted"
          >
            <HubPanel onNavigate={onNavigate} />
          </section>
          <nav
            aria-label={t('hub.moreSections', 'More in your Hub')}
            className="grid grid-cols-3 gap-1.5"
          >
            {LINK_SECTIONS.map((module) => (
              <NavSheetTile
                key={module.id}
                variant="tile"
                to={module.path}
                icon={module.icon}
                label={t(module.labelKey, module.defaultLabel)}
                active={module === activeModule}
                onClick={onNavigate}
              />
            ))}
          </nav>
        </>
      ) : (
        <HubSectionLinks onNavigate={onNavigate} />
      )}
      {/* The fastest way to contribute, one tap from every Hub surface. Signed-out
      visitors land on the sign-in gate, which returns them to /submit/scan. */}
      <LocalizedLink
        to="/submit/scan"
        onClick={onNavigate}
        className="flex min-h-12 items-center gap-2.5 rounded-container bg-foreground px-4 py-2 text-background no-underline transition-shadow hover:shadow-soft-hover"
      >
        <Camera size={18} aria-hidden className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-sm font-bold">
          {t('contribute.chooser.scanTitle', 'Add from a photo, file or link')}
        </span>
        <ArrowRight size={16} aria-hidden className="shrink-0" />
      </LocalizedLink>
    </div>
  );
}

export interface HeaderHubProps {
  /** `true` on the compact header's ink plate — `ghost` would render ink on ink. */
  onInk?: boolean;
}

/**
 * The desktop header's Hub entry: the same menu as the dock's Hub sheet, in a
 * popover (not a dropdown menu — Radix menus swallow Tab and typeahead, which
 * breaks the vibe editor). Badge = everything unread in the inbox. Also mounts
 * the user's inbox realtime channel.
 */
export function HeaderHub({ onInk = false }: HeaderHubProps = {}) {
  const { t } = useTranslation();
  useInboxRealtime();
  const total = useInboxUnreadCounts().all;
  const { user } = useAuth();
  // Friends who share their online status and are online now (null while loading).
  const onlineFriends = useOnlineFriendIds(user?.id)?.length ?? 0;
  const [open, setOpen] = useState(false);
  const baseLabel =
    total > 0
      ? t('header.hub.unread', 'Hub, {{count}} unread', { count: total })
      : t('header.mobileNav.hub', 'Hub');
  const label =
    onlineFriends > 0
      ? `${baseLabel}, ${t('header.hub.friendsOnline', '{{count}} friends online', { count: onlineFriends })}`
      : baseLabel;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
      }}
    >
      <PopoverAnchor virtualRef={HEADER_MENU_ANCHOR} />
      <PopoverTrigger asChild>
        <Button
          variant={onInk ? 'ghostReversed' : 'ghost'}
          size="icon"
          // Button shrinks every svg to 16px; keep the header icon at its
          // drawn size so it matches the search icon beside it.
          className={cn(
            'relative [&_svg]:size-7',
            onInk ? 'data-[state=open]:bg-background/15' : HEADER_TRIGGER_CLASS,
          )}
          aria-label={label}
          title={t('header.mobileNav.hub', 'Hub')}
        >
          <TransitIcon name="chat" size={24} />
          {total > 0 && (
            <span
              aria-hidden="true"
              // Magenta on the flagship track with `--track-ring` type (the
              // fill does not flip with the mode, so its type must not
              // either). `-end-1` so RTL pins it to the right corner.
              className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-badge bg-track-pink px-1 text-2xs font-bold leading-none text-track-ring"
            >
              {total > 99 ? '99+' : total}
            </span>
          )}
          {onlineFriends > 0 && (
            <span
              aria-hidden="true"
              data-testid="hub-friends-online-dot"
              // Online dot under the unread count: the same ink dot with a
              // paper ring the friend lists use, inverted on the ink plate.
              className={cn(
                'border-2 absolute -end-0.5 -bottom-0.5 h-3 w-3 rounded-full',
                onInk ? 'border-foreground bg-background' : 'border-background bg-foreground',
              )}
            />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        {...HEADER_MENU_PROPS}
        aria-label={t('header.mobileNav.hub', 'Hub')}
        className={HEADER_MENU_CLASS}
      >
        {/* The phone sheet has its own title; the popover gets a slim one, plus
            the way to Today (/hub), which is not a tab. */}
        <div className="flex items-center justify-between gap-4 px-1 pb-4">
          <span className="text-15 font-bold">{t('header.mobileNav.hub', 'Hub')}</span>
          <LocalizedLink
            to="/hub"
            onClick={() => setOpen(false)}
            className="inline-flex min-h-9 items-center gap-1 rounded-badge px-2 text-xs font-bold no-underline transition-colors hover:bg-surface-container-high"
          >
            {t('hub.calendar.today', 'Today')}
            <ArrowRight size={14} aria-hidden />
          </LocalizedLink>
        </div>
        <HubMenuBody onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
