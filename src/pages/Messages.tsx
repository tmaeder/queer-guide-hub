import { useEffect, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { AuthGate } from '@/components/layout/AuthGate';
import { PageContainer } from '@/components/layout/PageContainer';
import { MessagingInterface } from '@/components/messaging/MessagingInterface';
import { InboxFilterChips } from '@/components/messaging/InboxFilterChips';
import { useMeta } from '@/hooks/useMeta';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import type { InboxFilter } from '@/hooks/useInboxFeed';

const FILTERS: InboxFilter[] = ['all', 'chats', 'mail', 'alerts', 'trips', 'matches', 'groups'];

function parseInboxFilter(value: string | null): InboxFilter {
  value = value === 'conversations' ? 'chats' : value === 'updates' ? 'alerts' : value;
  return FILTERS.includes(value as InboxFilter) ? (value as InboxFilter) : 'all';
}

/**
 * /messages — the inbox on its own page (moved out of /hub 2026-11-22).
 * Chats, mail, trip mail and alerts in one rail + reading pane. The active
 * filter lives in `?filter=` so refresh and back keep it; `?conversation=`,
 * `?email=`, `?tripmail=` and `?compose=` deep links are read by
 * MessagingInterface.
 */
export default function Messages() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = parseInboxFilter(searchParams.get('filter'));

  const navigate = useLocalizedNavigate();

  useMeta({ title: t('inbox.pageTitle', 'Messages'), noIndex: true });

  // Pre-2026-07 deep links: ?tab=people was the address book, now /meet.
  const wantsPeople = searchParams.get('tab') === 'people';
  useEffect(() => {
    if (wantsPeople) navigate('/meet', { replace: true });
  }, [wantsPeople, navigate]);

  // From md the inbox fills the viewport below its own top edge, which moves
  // with the breadcrumb and the title row. Measured, not a constant: a constant
  // cut the card off. Phones have no fixed height: the list scrolls with the
  // page, because a second scroller inside it cut rows off above empty space.
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!pane) return;
    const publish = () =>
      pane.style.setProperty(
        '--inbox-top',
        `${Math.round(pane.getBoundingClientRect().top + window.scrollY)}px`,
      );
    publish();
    const observer = new ResizeObserver(publish);
    if (pane.previousElementSibling) observer.observe(pane.previousElementSibling);
    window.addEventListener('resize', publish);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', publish);
    };
  }, [pane]);

  const setFilter = (next: InboxFilter) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'all') params.delete('filter');
    else params.set('filter', next);
    ['conversation', 'email', 'tripmail', 'notification'].forEach((key) => params.delete(key));
    setSearchParams(params);
  };

  return (
    <PageContainer flush className="py-4 md:py-6">
      <AuthGate
        title={t('inbox.pageTitle', 'Messages')}
        description={t('inbox.signInDesc', 'Sign in to read your messages, mail and alerts.')}
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <h1 className="font-display text-headline leading-none">
              {t('inbox.pageTitle', 'Messages')}
            </h1>
            <InboxFilterChips value={filter} onChange={setFilter} />
          </div>
          <div ref={setPane}>
            <MessagingInterface
              filter={filter}
              search={searchParams.get('q') ?? ''}
              onSearchChange={(value) => {
                const next = new URLSearchParams(searchParams);
                if (value) next.set('q', value);
                else next.delete('q');
                setSearchParams(next, { replace: true });
              }}
              className="min-h-80 md:h-[calc(100dvh-var(--inbox-top,14rem)-1rem)]"
            />
          </div>
        </div>
      </AuthGate>
    </PageContainer>
  );
}
