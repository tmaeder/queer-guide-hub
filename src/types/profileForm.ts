import type { Profile } from '@/hooks/useProfile';

export interface ComingOutStatus {
  family: string;
  friends: string;
  work: string;
  public: string;
}

export interface PrivacySettings {
  profile_visibility: string;
  email_visible: boolean;
  phone_visible: boolean;
  identity_visibility?: string;
  relationships_visibility?: string;
  travel_visibility?: string;
  coming_out_visibility?: string;
  /** public | community | private — who sees posts/reviews/photos (default public). */
  contributions_visibility?: string;
  /** public | community | private — who sees friends/groups counts (default community). */
  social_visibility?: string;
  /**
   * What the profile shows about friends, to whoever social_visibility allows:
   * 'count' | 'hidden' (default count). No friend list exists — it would out the friends.
   */
  friends_display?: string;
  /** What the profile shows about groups: 'list' | 'count' | 'hidden' (default list). */
  groups_display?: string;
  /** public | community | friends | private — who sees the recent-activity feed (default private). */
  activity_visibility?: string;
  // Per-field gates — source of truth for get_public_profile_safe (string model,
  // not the dead *_public booleans). Tiers: public | community | friends | private.
  /** Who sees pronouns (default public — core identity expression). */
  pronouns_visibility?: string;
  /** Who sees chosen pride flags (default public — same rationale as pronouns). */
  flags_visibility?: string;
  /**
   * Decorate the avatar wherever it shows (default off): chosen flags as a ring,
   * plus a hanky pocket pin for eligible intimate members when one is worn.
   */
  decorate_avatar?: boolean;
  /**
   * Share read receipts in direct messages (default on; only an explicit false
   * turns them off). Reciprocal: off also hides other people's receipts.
   * Read by public.read_receipts_enabled().
   */
  read_receipts?: boolean;
  /** Who sees location (default public). */
  location_visibility?: string;
  /**
   * Show the age (never the date of birth) on the profile: 'public' = shown to
   * everyone who may see the profile, anything else = hidden (default). An
   * explicit opt-in, deliberately left out of the Privacy tab's grouped levels.
   */
  age_visibility?: string;
  /** Who sees website + social links (default friends). */
  contact_visibility?: string;
  /** Who sees interests, occupation, education (default community). */
  interests_visibility?: string;
  /**
   * Open web opt-in (default off): publishes public, unlabelled posts as an Atom
   * feed and lists @handle@queer.guide in WebFinger. Read by resolve_handle /
   * open_web_posts; only effective while profile_visibility is public.
   */
  open_web?: boolean;
  /**
   * Listed in similar_members for signed-in members with things in common
   * (default off). Implied while profile_visibility is public or community.
   */
  show_in_similar?: boolean;
  /** Lock-screen pushes and emails name no one and quote nothing (default off). */
  discreet_notifications?: boolean;
  /** Email on a sign-in from a device unused for 90 days (default on). */
  login_alerts?: boolean;
  /** Show the quick-exit button on every page (default off). */
  quick_exit?: boolean;
  /**
   * Whether accepted friends see your birthday (month + day ONLY — the year
   * and age are never exposed) on their hub calendar. 'friends' | 'private',
   * default private; consumed server-side by the friends_birthdays RPC.
   */
  birthday_visibility?: string;
}

export interface ProfileFormData {
  // Basic
  display_name: string;
  first_name: string;
  last_name: string;
  chosen_name: string;
  name_pronunciation: string;
  pronouns: string;
  /** Ordered pronoun sets — source of truth; `pronouns` is the derived display string. */
  pronoun_tags: string[];
  /** Pride flag ids from src/lib/flags (TS is the vocabulary; cap 8, DB CHECK). */
  identity_flags: string[];
  bio: string;
  location: string;
  date_of_birth: string;
  age_range: string;
  occupation: string;
  education: string;
  phone: string;
  website: string;

  // Identity
  gender_identity: string;
  sexual_orientation: string;
  coming_out_status: ComingOutStatus;
  chosen_family_status: string;
  disability_status: string;
  neurodivergent_status: string;
  cultural_background: string[];
  languages: string[];

  // Relationships — dating/intimacy preferences live in the opt-in Intimate module
  romantic_orientation: string;
  current_relationship_status: string;
  relationship_style: string;

  // Privacy
  privacy_settings: PrivacySettings;
}

// Unanswered, deliberately — the system must never assert a coming-out
// status the user didn't state. '' renders as the select placeholder and is
// only persisted as a real value once the user picks one.
const DEFAULT_COMING_OUT: ComingOutStatus = {
  family: '',
  friends: '',
  work: '',
  public: '',
};

const DEFAULT_PRIVACY: PrivacySettings = {
  profile_visibility: 'public',
  email_visible: false,
  phone_visible: false,
  identity_visibility: 'friends',
  relationships_visibility: 'friends',
  travel_visibility: 'public',
  coming_out_visibility: 'private',
  pronouns_visibility: 'public',
  flags_visibility: 'public',
  location_visibility: 'public',
  contact_visibility: 'friends',
  interests_visibility: 'community',
  birthday_visibility: 'private',
  age_visibility: 'private',
};

function str(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

function strArr(val: unknown): string[] {
  return Array.isArray(val) ? val.filter((v): v is string => typeof v === 'string') : [];
}

export function initFormData(profile: Profile | null | undefined): ProfileFormData {
  if (!profile) {
    return {
      display_name: '',
      first_name: '',
      last_name: '',
      chosen_name: '',
      name_pronunciation: '',
      pronouns: '',
      pronoun_tags: [],
      identity_flags: [],
      bio: '',
      location: '',
      date_of_birth: '',
      age_range: '',
      occupation: '',
      education: '',
      phone: '',
      website: '',
      gender_identity: '',
      sexual_orientation: '',
      coming_out_status: DEFAULT_COMING_OUT,
      chosen_family_status: '',
      disability_status: '',
      neurodivergent_status: '',
      cultural_background: [],
      languages: [],
      romantic_orientation: '',
      current_relationship_status: '',
      relationship_style: '',
      privacy_settings: DEFAULT_PRIVACY,
    };
  }

  const p = profile as Record<string, unknown>;
  const privacy = (p.privacy_settings ?? {}) as Partial<PrivacySettings>;
  const comingOut = (p.coming_out_status ?? DEFAULT_COMING_OUT) as Partial<ComingOutStatus>;

  return {
    display_name: str(p.display_name),
    first_name: str(p.first_name),
    last_name: str(p.last_name),
    chosen_name: str(p.chosen_name),
    name_pronunciation: str(p.name_pronunciation),
    pronouns: str(p.pronouns),
    pronoun_tags:
      strArr(p.pronoun_tags).length > 0
        ? strArr(p.pronoun_tags)
        : str(p.pronouns).trim()
          ? [str(p.pronouns).trim()]
          : [],
    identity_flags: strArr(p.identity_flags),
    bio: str(p.bio),
    location: str(p.location),
    date_of_birth: str(p.date_of_birth),
    age_range: str(p.age_range),
    occupation: str(p.occupation),
    education: str(p.education),
    phone: str(p.phone),
    website: str(p.website),

    gender_identity: str(p.gender_identity),
    sexual_orientation: str(p.sexual_orientation),
    coming_out_status: { ...DEFAULT_COMING_OUT, ...comingOut },
    chosen_family_status: str(p.chosen_family_status),
    disability_status: str(p.disability_status),
    neurodivergent_status: str(p.neurodivergent_status),
    cultural_background: strArr(p.cultural_background),
    languages: strArr((p.languages as Record<string, unknown>)?.list ?? p.languages),

    romantic_orientation: str(p.romantic_orientation),
    current_relationship_status: str(p.current_relationship_status),
    relationship_style: str(p.relationship_style),

    privacy_settings: { ...DEFAULT_PRIVACY, ...privacy },
  };
}

/** Minimum age for the platform */
export function getMinAgeDate(): Date {
  const today = new Date();
  return new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
}

export function isValidDob(dateStr: string): boolean {
  if (!dateStr) return true; // optional field
  const date = new Date(dateStr);
  return date <= getMinAgeDate() && date >= new Date('1900-01-01');
}

/**
 * Weighted profile completion (0-100). Counts only fields that drive a visible
 * feature — identity that shows everywhere (You) plus the personalization signal
 * that powers search/trips/recs. Dead identity fields (gender, orientation,
 * relationship_style) deliberately do NOT count, so nudges point users at data
 * that actually improves their experience. (2026-06-06 profile rethink.)
 *
 * This is the optimistic in-form preview. The DB is the source of truth — the
 * SQL scorer compute_profile_completion_score() (migration
 * 20260618110000_profile_completion_trigger.sql) writes profile_completion_percentage
 * on every save; keep the two weightings in sync.
 */
export function calculateCompletion(data: ProfileFormData, profile?: Profile | null): number {
  const p = (profile ?? {}) as Record<string, unknown>;

  const has = (v: unknown): boolean => {
    if (Array.isArray(v)) return v.length > 0;
    if (v && typeof v === 'object') return Object.keys(v).length > 0;
    return typeof v === 'string' ? v.trim().length > 0 : !!v;
  };
  const ratio = (items: unknown[]) => items.filter(has).length / items.length;

  // accessibility_needs lives inside travel_preferences jsonb, not a top-level column.
  const accessibilityNeeds = (p.travel_preferences as Record<string, unknown> | undefined)
    ?.accessibility_needs;

  // Core (50%): the "You" surface shown across the app.
  const core = [data.display_name, data.pronouns, data.location, data.languages, p.avatar_url];
  // Signal (40%): personalization that powers search / trips / recommendations.
  const signal = [p.interests, p.travel_preferences, accessibilityNeeds, data.bio];
  // Extras (10%): nice-to-have context.
  const extras = [data.first_name, data.occupation];

  return Math.round(ratio(core) * 50 + ratio(signal) * 40 + ratio(extras) * 10);
}
