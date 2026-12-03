import { PublicPagePhoto } from '@/components/editorial/PublicPagePhoto';
import { useEffect, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, Download, Puzzle, Wand2, ShieldCheck, Bug, Link2 } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { supabase } from '@/integrations/supabase/client';
import { PageContainer } from '@/components/layout/PageContainer';

const RELEASE_ZIP_URL = '/extension/queer-guide-extension.zip';
// Kept in step with the deployed zip by the `sync-extension-zip` CI workflow,
// which rebuilds public/extension/queer-guide-extension.zip on every manifest bump.
const RELEASE_VERSION = '1.0.2';
const RELEASE_SIZE = '~780 KB';
const DEV_BUILD_DOC =
  'https://github.com/tmaeder/queer-guide-hub/tree/main/extension#build--install-developer-mode';

const CAPTURE_TYPES = [
  { key: 'venues', fallback: 'Venues' },
  { key: 'events', fallback: 'Events' },
  { key: 'hotels', fallback: 'Hotels' },
  { key: 'marketplace', fallback: 'Marketplace' },
  { key: 'news', fallback: 'News' },
] as const;

interface ExtMeta {
  id: string;
  version?: string;
}

type ConnectStatus = 'idle' | 'connecting' | 'connected' | 'error';

/**
 * Public install page for registered users. Listens for a `qg-extension-ready`
 * window message that the extension's content-script bridge posts on every
 * queer.guide page load — if heard, we know the extension is installed and
 * offer a one-click "Connect" button that forwards the user's current
 * Supabase session into the extension. No magic-link round-trip.
 */
export default function ExtensionInstall() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();
  const [ext, setExt] = useState<ExtMeta | null>(null);
  const [status, setStatus] = useState<ConnectStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== window) return;
      if (e.origin !== window.location.origin) return;
      const data = e.data as
        { type?: string; id?: string; version?: string; ok?: boolean } | undefined;
      if (data?.type === 'qg-extension-ready' && typeof data.id === 'string') {
        setExt({ id: data.id, version: data.version });
      }
      if (data?.type === 'qg-session-ack') {
        setStatus(data.ok ? 'connected' : 'error');
        if (!data.ok) setErrorMsg('Extension did not accept the session.');
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  async function connect() {
    setStatus('connecting');
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session) throw new Error('no active session — please sign in first');
      window.postMessage(
        {
          type: 'qg-share-session',
          session: {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_in: data.session.expires_in,
            user: { id: data.session.user.id, email: data.session.user.email },
          },
        },
        window.location.origin,
      );
      // ack arrives via the message listener above
    } catch (e) {
      setStatus('error');
      setErrorMsg(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <PageContainer size="reading">
      <div className="flex items-center gap-4 mb-4">
        <Puzzle className="h-8 w-8" />
        <div>
          <h1 className="text-3xl font-bold">
            {t('extension.heading.title', 'queer.guide capture')}
          </h1>
          <p className="text-muted-foreground">
            {t(
              'extension.heading.subtitle',
              'Browser extension that turns any webpage into a structured suggestion for our moderators.',
            )}
          </p>
        </div>
        <div className="ml-auto">
          {ext && (
            <Badge variant="default" className="gap-1">
              <CheckCircle2 className="h-4 w-4" /> {t('extension.badge.installed', 'Installed')}
            </Badge>
          )}
        </div>
      </div>

      <PublicPagePhoto slug="extension" />
      <Captures />

      {ext ? (
        <ConnectCard
          status={status}
          ext={ext}
          onConnect={connect}
          errorMsg={errorMsg}
          signedIn={!!user}
          userEmail={user?.email ?? null}
          onSignIn={() => navigate('/auth')}
        />
      ) : (
        <InstallSteps />
      )}

      <Highlights />

      <div className="mt-10 text-sm text-muted-foreground">
        {t('extension.bug.label', 'Found a bug?')}{' '}
        <a
          className="underline inline-flex items-center gap-1"
          href="https://github.com/tmaeder/queer-guide-hub/issues/new"
          target="_blank"
          rel="noreferrer"
        >
          <Bug className="h-3 w-3" /> {t('extension.bug.cta', 'open an issue')}
        </a>
        .
      </div>
    </PageContainer>
  );
}

function ConnectCard({
  status,
  ext,
  onConnect,
  errorMsg,
  signedIn,
  userEmail,
  onSignIn,
}: {
  status: ConnectStatus;
  ext: ExtMeta;
  onConnect: () => void;
  errorMsg: string | null;
  signedIn: boolean;
  userEmail: string | null;
  onSignIn: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-xl flex items-center gap-2">
          <Link2 className="h-5 w-5" />
          {t('extension.connect.title', 'Connect this browser')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>
          {t('extension.connect.detected', 'Extension')} <code>{ext.id.slice(0, 6)}…</code>
          {ext.version ? ` v${ext.version}` : ''}{' '}
          {t('extension.connect.installed', 'is installed in this browser.')}
        </p>
        {status === 'connected' ? (
          <div className="bg-muted p-4">
            <p className="font-medium">{t('extension.connect.done.title', 'Connected.')}</p>
            <p className="text-muted-foreground">
              {t(
                'extension.connect.done.body',
                'Open the extension popup on any page to capture content for queer.guide.',
              )}
            </p>
          </div>
        ) : signedIn ? (
          <>
            <p className="text-muted-foreground">
              {t(
                'extension.connect.body',
                'Sign your queer.guide session into the extension so you can submit content from any webpage.',
              )}
              {userEmail ? (
                <>
                  {' '}
                  {t('extension.connect.signedInAs', 'Signed in as')} <strong>{userEmail}</strong>.
                </>
              ) : null}
            </p>
            <Button onClick={onConnect} disabled={status === 'connecting'}>
              {status === 'connecting' ? (
                <>
                  <TrackLoader size={16} className="mr-2" />{' '}
                  {t('extension.connect.connecting', 'Connecting…')}
                </>
              ) : (
                t('extension.connect.cta', 'Connect')
              )}
            </Button>
            {status === 'error' && errorMsg && (
              <p className="text-xs text-destructive">{errorMsg}</p>
            )}
          </>
        ) : (
          <>
            <p className="text-muted-foreground">
              {t(
                'extension.connect.signInPrompt',
                'Sign in to your queer.guide account to connect this browser and start submitting.',
              )}
            </p>
            <Button onClick={onSignIn}>{t('extension.signInGate.cta', 'Sign in')}</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function InstallSteps() {
  const { t } = useTranslation();
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-xl">
          {t('extension.steps.title', 'Install in 3 steps')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <Step n={1} title={t('extension.steps.s1.title', 'Download the latest build')}>
          <p className="text-sm text-muted-foreground mb-4">
            {t(
              'extension.steps.s1.body',
              "We don't have the extension on the Chrome Web Store yet. For now, grab the latest signed build.",
            )}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button asChild>
              <a href={RELEASE_ZIP_URL} download target="_blank" rel="noreferrer">
                <Download className="h-4 w-4 mr-2" />
                {t('extension.steps.s1.download', 'Download .zip')}
              </a>
            </Button>
            <span className="text-xs text-muted-foreground">
              v{RELEASE_VERSION} · {RELEASE_SIZE}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            {t(
              'extension.steps.s1.note',
              "Unzip it somewhere you won't accidentally delete (e.g. ~/Applications/queer-guide-extension).",
            )}
          </p>
        </Step>

        <Step n={2} title={t('extension.steps.s2.title', 'Load it in Chrome')}>
          <ol className="list-decimal pl-6 text-sm space-y-1">
            <li>{t('extension.steps.s2.l1', 'Open chrome://extensions in a new tab.')}</li>
            <li>{t('extension.steps.s2.l2', 'Toggle Developer mode on (top right).')}</li>
            <li>
              {t('extension.steps.s2.l3', 'Click Load unpacked and pick the unzipped folder.')}
            </li>
            <li>
              {t(
                'extension.steps.s2.l4',
                'The magenta puzzle icon shows up — pin it for one-click access.',
              )}
            </li>
          </ol>
          <p className="text-xs text-muted-foreground mt-2">
            {t(
              'extension.steps.s2.note',
              'Other Chromium browsers (Edge, Brave, Arc) work the same way. Firefox / Safari are not supported yet.',
            )}
          </p>
        </Step>

        <Step n={3} title={t('extension.steps.s3.title', 'Reload this page and Connect')}>
          <p className="text-sm">
            {t(
              'extension.steps.s3.body',
              'Once Chrome confirms the extension loaded, refresh this page. A “Connect” button will appear and one click signs the extension into your queer.guide account.',
            )}
          </p>
        </Step>

        <p className="text-xs text-muted-foreground">
          {t('extension.steps.dev.label', 'Want to build it yourself or contribute?')}{' '}
          <a className="underline" href={DEV_BUILD_DOC} target="_blank" rel="noreferrer">
            {t('extension.steps.dev.cta', 'Build instructions')}
          </a>
          .
        </p>
      </CardContent>
    </Card>
  );
}

function Captures() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 mb-6">
      <span className="text-sm text-muted-foreground">
        {t('extension.captures.label', 'Captures')}:
      </span>
      {CAPTURE_TYPES.map(({ key, fallback }) => (
        <Badge key={key} variant="secondary">
          {t(`extension.captures.${key}`, fallback)}
        </Badge>
      ))}
    </div>
  );
}

function Highlights() {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <Highlight
        icon={<Wand2 className="h-5 w-5" />}
        title={t('extension.highlights.smart.title', 'Smart capture')}
      >
        {t(
          'extension.highlights.smart.body',
          'Reads JSON-LD, OpenGraph, microdata and DOM heuristics — most pages just work.',
        )}
      </Highlight>
      <Highlight
        icon={<ShieldCheck className="h-5 w-5" />}
        title={t('extension.highlights.privacy.title', 'Privacy-first')}
      >
        {t(
          'extension.highlights.privacy.body',
          'Only runs when you click. No host permissions, no background tracking.',
        )}
      </Highlight>
      <Highlight
        icon={<CheckCircle2 className="h-5 w-5" />}
        title={t('extension.highlights.review.title', 'Always reviewed')}
      >
        {t(
          'extension.highlights.review.body',
          'Submissions land in a moderation queue, never live until approved.',
        )}
      </Highlight>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4">
      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-semibold">
        {n}
      </div>
      <div className="flex-1">
        <h3 className="font-semibold mb-1">{title}</h3>
        {children}
      </div>
    </div>
  );
}

function Highlight({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-element p-4 bg-surface-container">
      <div className="flex items-center gap-2 mb-1 font-semibold">
        {icon}
        {title}
      </div>
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
