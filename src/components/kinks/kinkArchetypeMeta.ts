import type { ComponentType } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUpFromLine,
  Compass,
  Crown,
  Drama,
  Eye,
  Flame,
  Heart,
  Layers,
  Link,
  Lock,
  Megaphone,
  Repeat,
  Sparkles,
  Users,
  Zap,
} from '@/components/icons';

type IconType = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;

/**
 * Icon, family colour and one-line description per archetype key. Families are
 * wayfinding (one track per family), never risk; type on a track fill is ink and
 * every disc carries the ring (tracks are under 3:1 against paper).
 */
export const ARCHETYPE_META: Record<
  string,
  { icon: IconType; disc: string; blurb: string; tag: string }
> = {
  dominant: { icon: Crown, disc: 'bg-track-pink', blurb: 'Likes to lead.', tag: 'dominant' },
  submissive: {
    icon: ArrowDown,
    disc: 'bg-track-pink',
    blurb: 'Likes to follow.',
    tag: 'submissive',
  },
  switch: { icon: Repeat, disc: 'bg-track-pink', blurb: 'Happy on either side.', tag: 'switch' },
  top: { icon: ArrowDownToLine, disc: 'bg-track-pink', blurb: 'Prefers giving.', tag: 'top' },
  bottom: {
    icon: ArrowUpFromLine,
    disc: 'bg-track-pink',
    blurb: 'Prefers receiving.',
    tag: 'bottom',
  },
  sadist: {
    icon: Flame,
    disc: 'bg-track-blue',
    blurb: 'Enjoys dishing out intensity.',
    tag: 'sadist',
  },
  masochist: {
    icon: Zap,
    disc: 'bg-track-blue',
    blurb: 'Enjoys taking intensity.',
    tag: 'masochist',
  },
  rigger: { icon: Link, disc: 'bg-track-blue', blurb: 'Does the tying.', tag: 'rigger' },
  rope_bunny: {
    icon: Lock,
    disc: 'bg-track-blue',
    blurb: 'Likes being tied up.',
    tag: 'rope-bunny',
  },
  tease: { icon: Sparkles, disc: 'bg-track-blue', blurb: 'Builds it up, slowly.', tag: 'tease' },
  exhibitionist: {
    icon: Megaphone,
    disc: 'bg-track-green',
    blurb: 'Likes an audience.',
    tag: 'exhibitionism',
  },
  voyeur: { icon: Eye, disc: 'bg-track-green', blurb: 'Likes to watch.', tag: 'voyeur' },
  non_monogamist: {
    icon: Users,
    disc: 'bg-track-green',
    blurb: 'The more, the merrier.',
    tag: 'non-monogamous',
  },
  roleplayer: { icon: Drama, disc: 'bg-track-green', blurb: 'Plays characters.', tag: 'roleplay' },
  fetishist: {
    icon: Layers,
    disc: 'bg-track-yellow',
    blurb: 'Into gear, textures and mess.',
    tag: 'fetish',
  },
  romantic: {
    icon: Heart,
    disc: 'bg-track-yellow',
    blurb: 'Leads with affection.',
    tag: 'romantic',
  },
  adventurer: {
    icon: Compass,
    disc: 'bg-track-yellow',
    blurb: 'Up for trying lots of things.',
    tag: 'kink',
  },
};

/** Glossary tag per checklist category. `penetration` has no general glossary entry. */
export const CATEGORY_TAGS: Partial<Record<string, string>> = {
  'affection-romance': 'affection',
  'bodies-attraction': 'attraction',
  'clothing-gear': 'clothing',
  'oral-hands': 'oral-sex',
  'anal-play': 'anal',
  'bondage-restraints': 'bondage',
  'impact-play': 'impact-play',
  'pain-intensity': 'pain-play',
  'sensation-tease': 'sensation-play',
  'power-dynamics': 'power-exchange',
  'cnc-scenarios': 'consensual-non-consent-cnc',
  'verbal-play': 'dirty-talk',
  'voyeur-exhib': 'voyeurism',
  'group-social': 'group-sex',
  'fluids-mess': 'piss-play',
  'toys-tech': 'sex-toy',
  'orgasm-control': 'orgasm-control',
  'roleplay-fantasy': 'roleplay',
  'materials-fetish': 'fetish',
};
