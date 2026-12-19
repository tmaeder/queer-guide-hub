/** Display names for booking hosts we import from; others show their hostname. */
const BOOKING_PROVIDERS: Record<string, string> = {
  'misterbandb.com': 'misterb&b',
  'booking.com': 'Booking.com',
  'airbnb.com': 'Airbnb',
  'expedia.com': 'Expedia',
  'hotels.com': 'Hotels.com',
};

/** The partner a booking link goes to, from the URL itself (never guessed). */
export function bookingProviderName(url: string | null | undefined): string | null {
  if (!url) return null;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
  return BOOKING_PROVIDERS[host] ?? host;
}
