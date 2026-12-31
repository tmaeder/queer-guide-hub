import './index.css';
import { healBootAssets } from './utils/assetHeal';
import { installR2ImageGuard } from './lib/r2ImageGuard';
import { prefetchInitialReviewLanding, preloadInitialRoute } from './initialRoute';

installR2ImageGuard();

async function loadApplication() {
  try {
    await import('./app-bootstrap');
    // Review-landing modules also share startup exports. Start their optional
    // prefetch only after the application graph has initialized, like other routes.
    void prefetchInitialReviewLanding(window.location.pathname, window.location.search).catch(() => {
      // The mounted queue can still fetch the first page normally.
    });
    // Route modules share startup exports; initialize that graph before warming them.
    preloadInitialRoute(window.location.pathname);
  } catch (error) {
    // The application graph may be stale after a deployment. Its own recovery
    // listeners cannot run if importing that graph failed, so heal it here.
    console.error('Unable to start Queer Guide', error);
    const url = new URL(window.location.href);
    if (url.searchParams.has('__fresh')) return;
    await healBootAssets();
    url.searchParams.set('__fresh', String(Date.now()));
    window.location.replace(url.toString());
  }
}

function startApplication() {
  const root = document.getElementById('root');
  if (root?.hasChildNodes() && document.visibilityState === 'visible') {
    // Pages already supplies useful introductory text and navigation. Give
    // that document one rendering opportunity before enhancing it with React.
    // No delay is needed for an empty development shell or a background tab.
    // Some webviews and embedded panes report 'visible' yet never deliver
    // animation frames, so the timeout guarantees the app still boots once.
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      void loadApplication();
    };
    requestAnimationFrame(() => requestAnimationFrame(start));
    setTimeout(start, 250);
  } else {
    void loadApplication();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startApplication, { once: true });
} else {
  startApplication();
}
