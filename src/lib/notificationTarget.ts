/** True when a notification links somewhere ('#' and empty mean it does not). */
export function hasNotificationTarget(target: string | null | undefined): target is string {
  return Boolean(target && target !== '#');
}
