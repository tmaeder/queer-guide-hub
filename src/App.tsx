import { BrowserRouter } from 'react-router';
import './i18n';
import { ActiveTripProvider } from '@/hooks/useActiveTrip';
import { AppProviders } from '@/providers/AppProviders';
import { BreadcrumbProvider } from '@/contexts/BreadcrumbContext';
import { PageEntityProvider } from '@/contexts/PageEntityContext';
import { LayoutShell } from '@/components/layout/LayoutShell';
import { AudioPlayerProvider } from '@/hooks/useAudioPlayer';
import { CallSessionProvider } from '@/components/calls/CallSessionProvider';
import { ScrollManager } from '@/components/routing/ScrollManager';
import { AppRoutes } from './routes';
import { ExternalNavigationNotice } from '@/components/routing/ExternalNavigationNotice';
import { NavigationViews } from '@/components/tracking/NavigationViews';
import { RedirectAttribution } from '@/components/tracking/RedirectAttribution';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { AccountLocaleSync } from '@/hooks/useAccountLocaleSync';

const App = () => (
  <ErrorBoundary section="app-root">
    <AppProviders>
      <BrowserRouter>
        {/* Owns the scroll offset across navigation. Renders null; mounted
            directly under the router so it sees every location change,
            including ones that never reach LayoutShell's subtree. */}
        <ScrollManager />
        <AccountLocaleSync />
        <NavigationViews />
        <RedirectAttribution />
        <ExternalNavigationNotice />
        <ActiveTripProvider>
          <BreadcrumbProvider>
            <PageEntityProvider>
              {/* Inside the router: the mini-bar links to the episode page, so
                  it needs a routing context. AppProviders sits OUTSIDE the
                  router, which is why the audio provider cannot live there. */}
              <AudioPlayerProvider>
                {/* A video call outlives navigation the same way. */}
                <CallSessionProvider>
                  <LayoutShell>
                    <AppRoutes />
                  </LayoutShell>
                </CallSessionProvider>
              </AudioPlayerProvider>
            </PageEntityProvider>
          </BreadcrumbProvider>
        </ActiveTripProvider>
      </BrowserRouter>
    </AppProviders>
  </ErrorBoundary>
);

export default App;
