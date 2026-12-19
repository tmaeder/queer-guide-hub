import { TourDirectory } from '@/components/events/TourDirectory';

/**
 * /events/retreats: LGBTQ+ yoga, wellness, nature and community retreats.
 * Rows are tour_departures with tour_type 'retreat'; dated ones are also
 * events (event_type 'retreat'), so they appear in the events feed too.
 */
export default function Retreats() {
  return <TourDirectory section="retreats" />;
}
