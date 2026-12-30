import { EventCard } from '@/components/events/EventCard';
import { StaggerGrid } from '@/components/animation/StaggerGrid';
import type { Database } from '@/integrations/supabase/types';

type Event = Database['public']['Tables']['events']['Row'];

interface EventGridViewProps {
  events: Event[];
  onViewDetails: (event: Event) => void;
  onUpdateAttendance?: (eventId: string, status: 'going' | 'interested' | 'not_going') => void;
}

export function EventGridView({ events, onViewDetails, onUpdateAttendance }: EventGridViewProps) {
  return (
    <StaggerGrid
      packPhotos
      className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:gap-6 md:grid-cols-3 lg:grid-cols-4"
    >
      {events.map((event) => (
        <EventCard
          key={event.id}
          event={event}
          onViewDetails={onViewDetails}
          onUpdateAttendance={onUpdateAttendance}
        />
      ))}
    </StaggerGrid>
  );
}
