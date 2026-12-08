import { useEffect } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useUsernameUserId } from '@/hooks/useUsernameUserId';
import { DEFAULT_LOCALE, isSupportedLocale } from '@/i18n/languages';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { recordProfileHit, usePublicLinkPage } from '@/hooks/useProfilePage';
import { PublicLinkPage } from './PublicLinkPage';

/** /u/:username — the shareable profile URL (QR codes). Members go to /user/:id; signed-out visitors see the public link page if the member turned it on, else sign in. */
export default function UsernameRedirect() {
  const { t } = useTranslation();
  const { username, locale } = useParams<{ username: string; locale?: string }>();
  const location = useLocation();
  const { user, loading } = useAuth();
  // Profiles are members-only, so the handle is resolved after sign-in.
  const resolved = useUsernameUserId(username, !!user);
  // Signed out: the member's opt-in public link page, if they turned it on.
  const publicPage = usePublicLinkPage(!loading && !user ? username : undefined);
  // A QR code carries ?qr=1: count the scan once the handle resolves.
  const [searchParams] = useSearchParams();
  const scannedId = searchParams.has('qr') ? (resolved.data ?? publicPage.data?.user_id) : null;
  useEffect(() => {
    if (scannedId) recordProfileHit(scannedId, 'qr');
  }, [scannedId]);
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';

  if (loading || (user && resolved.isPending) || (!user && publicPage.isPending))
    return <PageLoadingState variant="list" count={2} />;
  if (!user && publicPage.data) return <PublicLinkPage page={publicPage.data} />;
  if (!user)
    return (
      <Navigate to={`${prefix}/auth?redirect=${encodeURIComponent(location.pathname)}`} replace />
    );
  if (resolved.data) return <Navigate to={`${prefix}/user/${resolved.data}`} replace />;
  return (
    <PageContainer size="form">
      <div className="flex flex-col items-center gap-4 py-12 text-center">
        <h1 className="text-headline">
          {t('profile.usernameNotFound', 'No member with this username')}
        </h1>
        <p className="text-muted-foreground">@{username}</p>
        <Button asChild>
          <LocalizedLink to="/meet/members" className="no-underline">
            {t('profile.backToDirectory', 'Back to directory')}
          </LocalizedLink>
        </Button>
      </div>
    </PageContainer>
  );
}
