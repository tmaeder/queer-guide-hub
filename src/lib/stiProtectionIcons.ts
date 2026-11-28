import {
  Clock,
  Condom,
  FlaskConical,
  Hand,
  HeartPulse,
  Pill,
  Shield,
  Syringe,
} from '@/components/icons';

/** One mark per protection method (slugs from `sti_protection_methods`). */
export const PROTECTION_ICONS: Record<string, typeof Shield> = {
  'condom-use': Condom,
  'gloves-hygiene': Hand,
  'no-needle-sharing': Syringe,
  pep: Clock,
  prep: Pill,
  'testing-treatment': FlaskConical,
  'u-equals-u': HeartPulse,
  vaccination: Shield,
};

export const protectionIcon = (slug: string) => PROTECTION_ICONS[slug] ?? Shield;
