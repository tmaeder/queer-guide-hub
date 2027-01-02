import { useRef, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/EmptyState';
import { PageContainer } from '@/components/layout/PageContainer';
import { useAuth } from '@/hooks/useAuth';
import { useMeta } from '@/hooks/useMeta';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import {
  useListingClaimInvitation,
  useListingClaimInvitationAction,
} from '@/hooks/useListingClaimInvitation';

export default function ClaimInvitation() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const { user, signOut } = useAuth();
  // The URL is a bearer token: keep it out of search.
  useMeta({ noIndex: true });
  const navigate = useLocalizedNavigate();
  const { data: invitation, isLoading, error, refetch } = useListingClaimInvitation(token);
  const action = useListingClaimInvitationAction(token);
  const outcome = action.data?.status;
  // A second click can land before the first one re-renders the button as disabled.
  const submitting = useRef(false);
  const submit = (kind: 'accept' | 'decline') => {
    if (submitting.current) return;
    submitting.current = true;
    action.mutate(kind, {
      onSettled: () => {
        submitting.current = false;
      },
    });
  };
  const wrongAccount = action.error?.message.includes(
    'Open this link with the account that requested it',
  );

  const wrongRecipient = action.error?.message.includes(
    'Sign in with the verified email that received this invitation',
  );

  // Outreach emails tell people to click "This isn't mine"; they can do so even after the
  // link expired (the server allows declining an expired outreach invitation).
  const outreach = invitation?.origin === 'outreach';
  const declineButton = (
    <Button variant="outline" onClick={() => submit('decline')} disabled={action.isPending}>
      {outreach
        ? t('claimInvitation.notMine', "This isn't mine")
        : t('claimInvitation.decline', "This wasn't me")}
    </Button>
  );

  const openListings = (
    <Button className="self-start" onClick={() => navigate('/hub/listings')}>
      {t('claimInvitation.openListings', 'Go to my listings')}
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
        <p>
          {t(
            'claimInvitation.verified',
            'Welcome aboard! You now manage this listing. A good start: add a few photos and check your opening hours.',
          )}
        </p>
        {openListings}
      </>
    );
  } else if (outcome === 'pending') {
    body = (
      <>
        <p>
          {t(
            'claimInvitation.pending',
            'Thank you! A person on our team checks every claim to keep listings safe. We will email you as soon as it is done, usually within a few days.',
          )}
        </p>
        {openListings}
      </>
    );
  } else if (outcome === 'declined' || invitation?.status === 'declined') {
    body = (
      <p>
        {t(
          'claimInvitation.declined',
          'Thanks for letting us know. We will not send links to this address again.',
        )}
      </p>
    );
  } else if (invitation?.status === 'expired') {
    body = (
      <>
        <p>
          {t(
            'claimInvitation.expired',
            'This link has expired. You can ask for a new one on the listing page.',
          )}
        </p>
        {outreach && (
          <>
            {action.error && (
              <p role="alert" className="text-destructive">
                {action.error.message}
              </p>
            )}
            <div className="flex flex-wrap gap-2">{declineButton}</div>
          </>
        )}
      </>
    );
  } else if (invitation?.status === 'claimed') {
    body = <p>{t('claimInvitation.used', 'This link was already used.')}</p>;
  } else if (invitation?.status !== 'sent') {
    body = (
      <p>
        {t('claimInvitation.invalid', 'This link does not work. It may be incomplete or mistyped.')}
      </p>
    );
  } else {
    body = (
      <>
        <p>
          {invitation.private_invitation
            ? t(
                'claimInvitation.privateIntro',
                'Sign in or create an account with {{email}} and verify your email to accept this invitation. Your address will stay off the public listing.',
                { email: invitation.masked_email ?? '' },
              )
            : t(
                'claimInvitation.intro',
                'Welcome! We sent this link to {{email}}, the address on this listing. Take it over to add photos, keep opening hours and contact details current, and tell visitors what makes your place welcoming. It is free.',
                { email: invitation.masked_email ?? '' },
              )}
        </p>
        {invitation.requires_requester && (
          <p className="text-13 text-muted-foreground">
            {t(
              'claimInvitation.sameAccount',
              'Use the same queer.guide account that asked for this link.',
            )}
          </p>
        )}
        {action.error && (
          <p role="alert" className="text-destructive">
            {wrongAccount
              ? t(
                  'claimInvitation.wrongAccount',
                  "You're signed in with a different account than the one that asked for this link. Sign out and sign in with that account.",
                )
              : action.error.message}
          </p>
        )}
        {(wrongAccount || wrongRecipient) && (
          <Button variant="outline" className="self-start" onClick={() => void signOut()}>
            {t('claimInvitation.signOut', 'Sign out')}
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          {user ? (
            <Button onClick={() => submit('accept')} disabled={action.isPending}>
              {t('claimInvitation.accept', 'Take over this listing')}
            </Button>
          ) : (
            <Button
              onClick={() => navigate(`/auth?redirect=${encodeURIComponent(`/claim/${token}`)}`)}
            >
              {t('claimInvitation.signIn', 'Sign in to take over this listing')}
            </Button>
          )}
          {declineButton}
        </div>
      </>
    );
  }

  return (
    <PageContainer size="form">
      <Card>
        <CardContent className="flex flex-col gap-4 p-6">
          <h1 className="font-display text-headline leading-tight">
            {invitation?.listing_name ?? t('claimInvitation.title', 'Is this your place?')}
          </h1>
          {body}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
