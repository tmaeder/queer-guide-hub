import { Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useActiveTrip } from '@/hooks/useActiveTrip';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import {
  clearTripCapture,
  readTripCapture,
  type StoredTripCapture,
} from '@/lib/trips/tripCaptureIntent';
import { trackTripEvent } from '@/utils/tripTracking';
import { stripLocale } from '@/lib/locale';
import { lazyRetry } from '@/utils/lazyRetry';

// Loaded only when a stored intent resumes after sign-in: every page mounts
// this component, and almost none of them ever opens either dialog.
const AddToTripDialog = lazyRetry(() =>
  import('@/components/trips/AddToTripDialog').then((m) => ({ default: m.AddToTripDialog })),
);
const CreateTripDialog = lazyRetry(() =>
  import('@/components/trips/CreateTripDialog').then((m) => ({ default: m.CreateTripDialog })),
);

export function TripIntentResume() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useLocalizedNavigate();
  const { openDock } = useActiveTrip();
  const [pending, setPending] = useState<StoredTripCapture | null>(null);

  useEffect(() => {
    if (!user || pending) return;
    const routePath = stripLocale(pathname);
    if (
      routePath === '/auth' ||
      routePath.startsWith('/auth/') ||
      routePath === '/onboarding' ||
      routePath.startsWith('/onboarding/') ||
      routePath === '/claim-username'
    ) {
      return;
    }
    const stored = readTripCapture();
    if (!stored) return;
    clearTripCapture();
    trackTripEvent('trip_intent_resumed', {
      kind: stored.intent.kind,
      source: stored.source,
      auth_state: 'signed_in',
    });
    if (stored.intent.kind === 'open_active_trip') {
      openDock();
      if (pathname !== stored.returnTo) navigate(stored.returnTo, { replace: true });
      return;
    }
    if (stored.intent.kind === 'add_collection') {
      navigate('/hub/saved', { replace: true });
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setPending(stored);
    });
    if (pathname !== stored.returnTo) navigate(stored.returnTo, { replace: true });
    return () => {
      cancelled = true;
    };
  }, [navigate, openDock, pathname, pending, user]);

  if (!pending) return null;
  const close = () => setPending(null);

  if (pending.intent.kind === 'add_entity') {
    return (
      <Suspense fallback={null}>
        <AddToTripDialog
          open
          onClose={close}
          entity={pending.intent.entity}
          source={pending.source}
        />
      </Suspense>
    );
  }
  if (pending.intent.kind === 'start_destination') {
    return (
      <Suspense fallback={null}>
        <CreateTripDialog
          open
          onClose={close}
          initialGeo={pending.intent.destination}
          initialStart={pending.intent.startDate}
          initialEnd={pending.intent.endDate}
          source={pending.source}
        />
      </Suspense>
    );
  }
  return null;
}
