import { useState, useMemo, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Users } from '@/components/icons';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useAuth } from '@/hooks/useAuth';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { useTranslation } from 'react-i18next';
import {
  useUserDirectoryQuery,
  defaultUserFilters,
  UserFilters,
} from '@/hooks/useUserDirectoryQuery';
import { UserDirectoryFilters } from '@/components/user-directory/UserDirectoryFilters';
import { UserDirectoryGrid } from '@/components/user-directory/UserDirectoryGrid';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';

const UserDirectory = ({
  embedded = false,
  initialLocation,
  leading,
  query,
}: {
  embedded?: boolean;
  initialLocation?: string;
  /** Goes first in the filter row: the Dating toggle on /meet/members. */
  leading?: ReactNode;
  /** Search text owned by the page (/search). Set, it replaces the
   *  directory's own search box. */
  query?: string;
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const location = useLocation();
  const [filters, setFilters] = useState<UserFilters>({
    ...defaultUserFilters,
    location: initialLocation ?? '',
    // /search links here with ?q= for "See all members".
    searchQuery: new URLSearchParams(location.search).get('q') ?? '',
  });

  const effectiveFilters = query !== undefined ? { ...filters, searchQuery: query } : filters;

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.location) count++;
    if (filters.ageRange && filters.ageRange !== 'all') count++;
    if (filters.occupation) count++;
    if (filters.education && filters.education !== 'all') count++;
    if (filters.interests.length > 0) count++;
    if (filters.genderIdentity && filters.genderIdentity !== 'all') count++;
    if (filters.isVerified) count++;
    if (filters.isBusiness) count++;
    if (filters.facePhotoOnly) count++;
    return count;
  }, [filters]);

  const {
    data: profiles,
    isLoading,
    isError,
    refetch,
  } = useUserDirectoryQuery({
    filters: effectiveFilters,
  });

  const clearAllFilters = () => {
    setFilters(defaultUserFilters);
  };

  const memberCount = profiles?.length ?? 0;
  const signIn = () =>
    navigate(`/auth?redirect=${encodeURIComponent(location.pathname + location.search)}`);
  // Signed out with nothing readable: the empty state carries the one sign-in
  // prompt, so the note and the search (which cannot find members a visitor
  // may not read) step aside.
  const signedOutEmpty =
    !user && !isLoading && !isError && memberCount === 0 && !effectiveFilters.searchQuery;

  const Container = embedded ? 'div' : PageContainer;
  return (
    <Container className="flex flex-col gap-8">
      {!embedded && (
        <PageHeader
          title={t('pages.members.title', 'Members')}
          subtitle={t(
            'pages.members.subtitle',
            'Find people by place, interests, identity, and the communities you share.',
          )}
        >
          {!isLoading && !isError && (
            <div className="flex flex-wrap gap-2 text-13">
              <span className="inline-flex items-center gap-2 rounded-full bg-muted px-4 py-2 font-medium">
                <Users className="h-4 w-4" />
                {memberCount}{' '}
                {memberCount === 1
                  ? t('pages.members.member', 'member')
                  : t('pages.members.members', 'members')}
                {!user && ` ${t('pages.members.visible', 'visible')}`}
              </span>
            </div>
          )}
        </PageHeader>
      )}

      {!user && !signedOutEmpty && (
        // A contained note, so it does not read as a second header action beside "Live map".
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-element bg-surface-container p-4 text-sm">
          <p className="max-w-reading text-muted-foreground">
            {t(
              'meetCompany.peopleSignIn',
              'Browse public profiles. Sign in for more details and to start a conversation.',
            )}
          </p>
          <Button size="sm" onClick={signIn}>
            {t('pages.members.signInToBrowse', 'Sign in to browse')}
          </Button>
        </div>
      )}

      {!signedOutEmpty && (
        <UserDirectoryFilters
          filters={filters}
          setFilters={setFilters}
          activeFiltersCount={activeFiltersCount}
          clearAllFilters={clearAllFilters}
          isAuthed={!!user}
          leading={leading}
          hideSearch={query !== undefined}
        />
      )}

      {isLoading ? (
        <PageLoadingState count={6} />
      ) : isError ? (
        <Card>
          <CardContent className="pt-6 flex flex-col items-center gap-4 text-center">
            <p className="font-semibold text-foreground">
              {t('pages.members.loadErrorTitle', 'Members could not be loaded.')}
            </p>
            <p className="text-sm text-muted-foreground max-w-md">
              {t('pages.members.loadErrorBody', 'Try again in a moment.')}
            </p>
            <Button variant="soft" onClick={() => refetch()}>
              {t('travelMeet.retry', 'Try again')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <UserDirectoryGrid
          profiles={profiles}
          filters={effectiveFilters}
          setFilters={setFilters}
          activeFiltersCount={activeFiltersCount}
          isAuthed={!!user}
          clearAllFilters={clearAllFilters}
          onSignIn={signIn}
        />
      )}
    </Container>
  );
};

export default UserDirectory;
