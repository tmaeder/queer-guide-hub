/**
 * SubmitHub — the `/submit` page.
 *
 * This is the PAGE MOUNT of the same `ContributeSurface` the global FAB opens,
 * not a second implementation. The page used to own a scan-first hero plus a
 * grid of type cards; all of that moved into the surface so there is one
 * chooser, one set of branches and one code path.
 *
 * The route survives the merge for three measured reasons: ~20 internal links
 * point at `/submit` and its per-type children, `/submit` is in
 * `scripts/prerender.mjs`, and the FAB is mounted via `lazyOptional` — which
 * renders nothing at all if its chunk permanently fails to load. A FAB-only
 * world would lose every contribution path silently, so the URLs are the
 * fallback as well as the deep links.
 *
 * `?intent=` opens a branch directly, which is what `/submit/feedback`
 * redirects to.
 */

import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';
import { ContributeSurface } from '@/components/contribute/ContributeSurface';
import { intentFromSearch, type ContributeIntent } from '@/components/contribute/contributeIntents';

const SubmitHub = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();

  const intent = intentFromSearch(location.search);

  // The branch lives in the URL rather than in component state so a deep link
  // works, the back button steps out of a branch instead of leaving the page,
  // and `/submit?intent=feedback` is a real address someone can be sent.
  const setIntent = useCallback(
    (next: ContributeIntent | null) => {
      const params = new URLSearchParams(location.search);
      if (next) params.set('intent', next);
      else params.delete('intent');
      const query = params.toString();
      navigate({ pathname: location.pathname, search: query ? `?${query}` : '' }, { replace: false });
    },
    [location.pathname, location.search, navigate],
  );

  return (
    <PageContainer size="reading">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => navigate(-1)}
        className="-ml-4 mb-6 flex items-center gap-2"
      >
        <ArrowLeft size={16} />
        Back
      </Button>

      <header className="mb-10">
        <Eyebrow>{t('pages.submit.eyebrow', 'Contribute')}</Eyebrow>
        <h1 className="mt-2 font-bold text-display">
          {t('pages.submit.title', 'Contribute to Queer Guide')}
        </h1>
        <p className="mt-4 max-w-prose text-body-lg leading-[1.6] text-muted-foreground">
          {t(
            'pages.submit.subtitle',
            "Help build the world's most comprehensive LGBTQ+ directory. All submissions are reviewed before publishing.",
          )}
        </p>
      </header>

      <ContributeSurface
        intent={intent}
        onIntentChange={setIntent}
        // Page mode takes no screenshot: the capture exists to photograph the
        // page a reader was looking at when they opened the dialog over it,
        // and here the page IS the form.
        screenshot={null}
        onClose={() => setIntent(null)}
      />
    </PageContainer>
  );
};

export default SubmitHub;
