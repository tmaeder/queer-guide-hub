import { BrowserRouter } from 'react-router';
import './i18n';
import { ActiveTripProvider } from '@/hooks/useActiveTrip';
import { AppProviders } from '@/providers/AppProviders';
import { BreadcrumbProvider } from '@/contexts/BreadcrumbContext';
import { PageEntityProvider } from '@/contexts/PageEntityContext';
import { LayoutShell } from '@/components/layout/LayoutShell';
import { AudioPlayerProvider } from '@/hooks/useAudioPlayer';
import { ScrollManager } from '@/components/routing/ScrollManager';
import { AppRoutes } from './routes';
import { ErrorBoundary } from '@/components/ErrorBoundary';

const App = () => (
  <ErrorBoundary section="app-root">
    <AppProviders>
      <BrowserRouter>
        {/* Owns the scroll offset across navigation. Renders null; mounted
            directly under the router so it sees every location change,
            including ones that never reach LayoutShell's subtree. */}
        <ScrollManager />
        <ActiveTripProvider>
          <BreadcrumbProvider>
            {/* Wraps LayoutShell, not AppRoutes: the contribute dialog is
                global chrome rendered BY the shell, and it is the reader of
                this context. A provider inside AppRoutes would leave the
                dialog outside it, reading null forever. */}
            <PageEntityProvider>
              {/* Inside the router: the mini-bar links to the episode page, so
                  it needs a routing context. AppProviders sits OUTSIDE the
                  router, which is why the audio provider cannot live there. */}
              <AudioPlayerProvider>
                <LayoutShell>
                  <AppRoutes />
                </LayoutShell>
              </AudioPlayerProvider>
            </PageEntityProvider>
          </BreadcrumbProvider>
        </ActiveTripProvider>
      </BrowserRouter>
    </AppProviders>
  </ErrorBoundary>
);

export default App;
