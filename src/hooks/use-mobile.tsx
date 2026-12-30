import { useSyncExternalStore } from 'react';
import { createMediaQueryStore } from '@/lib/mediaQueryStore';

const MOBILE_BREAKPOINT = 768;
const mobile = createMediaQueryStore(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);

export function useIsMobile(): boolean {
  return useSyncExternalStore(mobile.subscribe, mobile.getSnapshot, mobile.getServerSnapshot);
}
