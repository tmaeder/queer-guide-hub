/**
 * A duration choice in the status dialog. `keep` means "leave the time that
 * is already saved": an absolute timestamp read back from the profile matches
 * none of the relative presets, so mapping it onto one would silently move it
 * on save.
 */
export type Duration = 'keep' | '1h' | '4h' | 'day' | 'tomorrow' | 'never' | 'off';

/** Resolve a duration choice to an absolute ISO time, or null for none. */
export function resolveDuration(
  choice: Duration,
  saved: string | null,
  now: Date = new Date(),
): string | null {
  switch (choice) {
    case 'keep':
      return saved;
    case '1h':
      return new Date(now.getTime() + 3600_000).toISOString();
    case '4h':
      return new Date(now.getTime() + 4 * 3600_000).toISOString();
    case 'day': {
      // End of the local day.
      const end = new Date(now);
      end.setHours(23, 59, 0, 0);
      return end.toISOString();
    }
    case 'tomorrow': {
      // 08:00 local time tomorrow.
      const morning = new Date(now);
      morning.setDate(morning.getDate() + 1);
      morning.setHours(8, 0, 0, 0);
      return morning.toISOString();
    }
    default:
      return null;
  }
}
