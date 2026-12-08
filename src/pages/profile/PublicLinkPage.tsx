import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';
import { AvatarDisplay } from '@/components/profile/AvatarDisplay';
import type { AvatarConfig } from '@/components/profile/avatarConfig';
import { FlagChipRow } from '@/components/profile/FlagChip';
import { SocialAccountsDisplay } from '@/components/profile/SocialAccountsDisplay';
import { FeaturedEventsList } from '@/components/profile/ProfileLinkPageParts';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { trackForUser, type Track } from '@/components/transit/routeBulletMap';
import { recordProfileHit, type PublicLinkPage as PageData } from '@/hooks/useProfilePage';
import { useMeta } from '@/hooks/useMeta';
import { cn } from '@/lib/utils';

/** vCard 3.0 with the handle, profile URL, bio and public links. */
function vcard(page: PageData, url: string) {
  const esc = (v: string) => v.replace(/([\\,;])/g, '\\$1').replace(/\n/g, '\\n');
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${esc(`@${page.username}`)}`,
    `NICKNAME:${esc(page.username)}`,
    `URL:${url}`,
    ...page.links.map((l) => `URL;TYPE=${esc(l.title?.trim() || l.platform)}:${l.url}`),
    ...(page.bio ? [`NOTE:${esc(page.bio)}`] : []),
    'END:VCARD',
  ].join('\r\n');
}

function saveContact(page: PageData) {
  const url = `${window.location.origin}/u/${page.username}`;
  const blob = new Blob([vcard(page, url)], { type: 'text/vcard' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `${page.username}.vcf`;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

const BAND: Record<Track, string> = {
  pink: 'bg-track-pink',
  blue: 'bg-track-blue',
  green: 'bg-track-green',
  yellow: 'bg-track-yellow',
};

/** The member's opt-in public link page, shown to signed-out visitors at /u/:handle. */
export function PublicLinkPage({ page }: { page: PageData }) {
  const { t } = useTranslation();
  useMeta({ title: `@${page.username}`, noIndex: true });
  useEffect(() => recordProfileHit(page.user_id, 'view'), [page.user_id]);
  const track = page.theme ?? trackForUser(page.user_id);

  return (
    <PageContainer size="form">
      <section className="overflow-hidden rounded-container bg-card shadow-soft">
        <div aria-hidden="true" className={cn('h-20', BAND[track])} />
        <div className="flex flex-col items-center gap-4 px-6 pb-8 text-center">
          <div className="-mt-12 rounded-full border-[3px] border-foreground bg-card">
            <AvatarDisplay
              avatarUrl={page.avatar_url ?? undefined}
              avatarConfig={page.avatar_config as AvatarConfig | undefined}
              email={page.user_id}
              size="xl"
            />
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="break-words font-display text-headline">@{page.username}</h1>
            {page.pronouns && <p className="text-13 text-muted-foreground">{page.pronouns}</p>}
          </div>
          {page.bio && <p className="max-w-prose text-body-lg">{page.bio}</p>}
          <FlagChipRow flagIds={page.identity_flags} />
          <div className="w-full text-left">
            <SocialAccountsDisplay
              socialAccounts={page.links}
              onLinkClick={(url) => recordProfileHit(page.user_id, 'link', url)}
            />
          </div>
          <div className="w-full text-left">
            <FeaturedEventsList ids={page.event_ids} />
          </div>
          <Button onClick={() => saveContact(page)}>
            {t('profile.linkPage.saveContact', 'Save contact')}
          </Button>
          <Button asChild variant="outline">
            <LocalizedLink to={`/auth?redirect=${encodeURIComponent(`/u/${page.username}`)}`}>
              {t('profile.linkPage.signInFull', 'Sign in to see the full profile')}
            </LocalizedLink>
          </Button>
        </div>
      </section>
    </PageContainer>
  );
}
