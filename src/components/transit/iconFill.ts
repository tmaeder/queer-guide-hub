import type { TransitIconName } from './transitIconPaths';

/**
 * Icons whose "on" state fills with their track colour (saved, starred, liked).
 * Its own module so the icon components can read it without importing the
 * drawing data (see iconRegistry.ts).
 */
export const FILLABLE_ICONS: ReadonlySet<TransitIconName> = new Set<TransitIconName>([
  'saved',
  'star',
  'bookmark',
  'thumbs-up',
  'thumbs-down',
]);
