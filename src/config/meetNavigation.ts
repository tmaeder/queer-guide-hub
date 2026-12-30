import { Compass, Heart, UserCheck, Users, UsersRound } from '@/components/icons';

/** Shared by global wayfinding and the Meet page frame. */
export const MEET_NAV = [
  { to: '/people', labelKey: 'header.nav.meetDiscover', fallback: 'Discover', icon: Compass },
  { to: '/people/members', labelKey: 'header.nav.people', fallback: 'People', icon: Users },
  { to: '/people/groups', labelKey: 'header.nav.groups', fallback: 'Groups', icon: UsersRound },
  { to: '/people/dating', labelKey: 'header.nav.dating', fallback: 'Dating', icon: Heart },
  {
    to: '/people/friends',
    labelKey: 'header.nav.connections',
    fallback: 'Connections',
    icon: UserCheck,
  },
] as const;
