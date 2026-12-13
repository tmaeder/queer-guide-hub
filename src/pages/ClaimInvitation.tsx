import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/EmptyState';
import { PageContainer } from '@/components/layout/PageContainer';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import {
  useListingClaimInvitation,
  useListingClaimInvitationAction,
} from '@/hooks/useListingClaimInvitation';

export default function ClaimInvitation() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const { data: invitation, isLoading, error, refetch } = useListingClaimInvitation(token);
  const action = useListingClaimInvitationAction(token);
  const outcome = action.data?.status;

  const openListings = (
    <Button className="self-start" onClick={() => navigate('/hub/listings')}>
      {t('claimInvitation.openListings', 'Open my listings')}
    </Button>
  );

  let body: ReactNode;
  if (isLoading) {
    body = <Skeleton className="h-40 w-full rounded-container" />;
  } else if (error) {
    body = <ErrorState onRetry={() => void refetch()} />;
  } else if (outcome === 'verified') {
    body = (
      <>
        <p>{t('claimInvitation.verified', 'You now manage this listing.')}</p>
        {openListings}
      </>
    );
  } else if (outcome === 'pending') {
    body = (
      <>
        <p>
          {t(
            'claimInvitation.pending',
            'Your claim is in. An admin will review it and email you the result.',
          )}
        </p>
        {openListings}
      </>
    );
  } else if (outcome === 'declined' || invitation?.status === 'declined') {
    body = (
      <p>
        {t('claimInvitation.declined', 'Thanks. We will not send links to this address again.')}
      </p>
    );
  } else if (invitation?.status === 'expired') {
    body = <p>{t('claimInvitation.expired', 'This link has expired')}</p>;
  } else if (invitation?.status === 'claimed') {
    body = <p>{t('claimInvitation.used', 'This link was already used')}</p>;
  } else if (invitation?.status !== 'sent') {
    body = <p>{t('claimInvitation.invalid', 'This link is not valid')}</p>;
  } else {
    body = (
      <>
        <p>
          {t(
            'claimInvitation.intro',
            'This link was sent to {{email}}, the address on this listing. Manage the listing to update its details on queer.guide.',
            { email: invitation.masked_email ?? '' },
          )}
        </p>
        {invitation.requires_requester && (
          <p className="text-13 text-muted-foreground">
            {t(
              'claimInvitation.sameAccount',
              'Use the queer.guide account that asked for this link.',
            )}
          </p>
        )}
        {action.error && (
          <p role="alert" className="text-destructive">
            {action.error.message}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {user ? (
            <Button onClick={() => action.mutate('accept')} disabled={action.isPending}>
              {t('claimInvitation.accept', 'Manage this listing')}
            </Button>
          ) : (
            <Button onClick={() => navigate(`/auth?redirect=/claim/${token}`)}>
              {t('claimInvitation.signIn', 'Sign in to manage this listing')}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => action.mutate('decline')}
            disabled={action.isPending}
          >
            {t('claimInvitation.decline', "This wasn't me")}
          </Button>
        </div>
      </>
    );
  }

  return (
    <PageContainer size="form">
      <Card>
        <CardContent className="flex flex-col gap-4 p-6">
          <h1 className="font-display text-headline leading-tight">
            {invitation?.listing_name ?? t('claimInvitation.title', 'Manage a listing')}
          </h1>
          {body}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
