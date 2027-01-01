import { useState } from 'react';
import { Spotify, Youtube } from '@/components/icons/brand';
import {
  mediaKey,
  mediaMetadataPattern,
  mediaKindKey,
  mediaTitleKey,
  personalityMedia,
} from '@/lib/personalityMedia';
import { KnowledgeReferences } from '@/components/knowledge/KnowledgeReferences';
import { buildCfSrcSet } from '@/utils/cloudflareOptimizations';
import { PersonalityText } from '@/components/personalities/PersonalityText';
import { PersonalityPortraitCredit } from '@/components/personalities/PersonalityPortraitCredit';
import {
  publicConnection,
  localizedPersonalityField,
  CONNECTION_LABELS,
  type PersonalityEditorial,
} from '@/lib/personalityEditorial';
import { ScrollReveal } from '@/components/animation/ScrollReveal';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { personalityProfessionLabel } from '@/lib/professionDisplay';
import { calculateAge } from '@/lib/personAge';
import { localizedCountryName } from '@/lib/localizedCountryName';
import {
  Music,
  Waves,
  X,
  Play,
  ExternalLink,
  Calendar,
  MapPin,
  Briefcase,
  Star,
  Heart,
  Verified,
  Tag,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { TagChipRow } from '@/components/tags/TagChipRow';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ReportButton } from '@/components/moderation/ReportButton';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { ShareMenu } from '@/components/share/ShareMenu';
import { Editable } from '@/components/admin/inline/Editable';
import { SocialCards } from '@/components/social/SocialCard';
import { splitLinksByCategory } from '@/lib/social/registry';
import type { Personality } from '@/hooks/usePersonalities';
import { fetchPublicPersonalityBySlugOrId } from '@/hooks/usePageFetchers';
import { formatPersonDateRange, isoDateAttr } from '@/lib/personDate';
import { usePersonalityRelated } from '@/hooks/usePersonalityRelated';
import { useTranslation } from 'react-i18next';
import { resolveHistoricalPlace, type HistoricalNameEntry } from '@/lib/historicalPlace';
import { codeToFlagEmoji } from '@/lib/countryFlag';
import { resolvePublisherName } from '@/lib/publisherName';
import { continuationUrl } from '@/lib/proseFragment';
import {
  dedupeClassifications,
  lifespanYears,
  primaryProfession,
  sameClassification,
} from '@/lib/personClassification';

export interface PersonalityBirthCity {
  id: string;
  name: string | null;
  name_de?: string | null;
  name_en?: string | null;
  historical_names?: HistoricalNameEntry[] | null;
  country?: { code?: string | null; name: string | null; flag_emoji?: string | null } | null;
}

export interface PersonalityDeathCity {
  id: string;
  name: string | null;
  name_de?: string | null;
  name_en?: string | null;
  country?: { code?: string | null; name: string | null; flag_emoji?: string | null } | null;
}

export type PersonalityWithBirthCity = Personality & {
  birth_city?: PersonalityBirthCity | null;
  death_city?: PersonalityDeathCity | null;
};

// Imports may write structured objects into fields/achievements (e.g.
// {"parties": [...]}, {"type": "award_detail", "text": "..."}). The detail
// page renders plain strings, so keep strings and unwrap a string `text`
// property; drop everything else instead of crashing React.
function toRenderableStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry === 'string') return [entry];
    if (entry && typeof entry === 'object') {
      const text = (entry as { text?: unknown }).text;
      if (typeof text === 'string' && text.trim()) return [text];
    }
    return [];
  });
}

export function transformPersonality(data: Record<string, unknown>): PersonalityWithBirthCity {
  const birthCity = (data.birth_city ?? null) as PersonalityBirthCity | null;
  const deathCity = (data.death_city ?? null) as PersonalityDeathCity | null;
  return {
    ...(data as unknown as Personality),
    fields: toRenderableStrings(data.fields),
    achievements: toRenderableStrings(data.achievements),
    social_links: (data.social_links as Record<string, unknown>) || {},
    tags: (data.tags as string[]) || [],
    verification_status:
      (data.verification_status as 'pending' | 'verified' | 'disputed') || 'pending',
    visibility: (data.visibility as 'public' | 'private' | 'draft') || 'public',
    birth_city: birthCity,
    death_city: deathCity,
  };
}

export async function fetchPersonalityBySlug(
  slug: string,
): Promise<PersonalityWithBirthCity | null> {
  const data = await fetchPublicPersonalityBySlugOrId<Record<string, unknown>>(slug);
  if (!data) return null;
  return transformPersonality(data);
}

// Canonical implementation lives in `@/lib/personAge` — re-exported here because
// this page's tests and callers already import it from this module.
export { calculateAge };

// Admin-curated cause-of-death slugs (see config/contentTypes/personality.ts)
// → public display labels. Unknown/other stay hidden — no speculation.
const CAUSE_OF_DEATH_LABELS: Record<string, string> = {
  natural: 'Natural causes',
  illness: 'Illness',
  hiv_aids: 'HIV/AIDS-related illness',
  suicide: 'Suicide',
  homicide: 'Homicide',
  accident: 'Accident',
  overdose: 'Overdose',
  execution: 'Execution',
};

export function causeOfDeathLabel(cause?: string | null): string | null {
  if (!cause) return null;
  return CAUSE_OF_DEATH_LABELS[cause] ?? null;
}

export function getInitials(name: string) {
  return name
    .split(' ')
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

function VerificationBadge({ status }: { status: Personality['verification_status'] }) {
  const { t } = useTranslation();
  if (status === 'verified') {
    return (
      <Badge variant="secondary" style={{ alignItems: 'center', gap: '0.25rem' }} className="flex">
        <Verified size={12} />
        {t('pages.personalities.ui.verified', 'Verified')}
      </Badge>
    );
  }
  if (status === 'disputed') {
    return (
      <Badge
        variant="secondary"
        style={{ alignItems: 'center', gap: '0.25rem', backgroundColor: 'hsl(var(--muted))' }}
        className="flex text-muted-foreground"
      >
        {t('pages.personalities.ui.disputed', 'Disputed')}
      </Badge>
    );
  }
  return null;
}

interface PersonalityHeroProps {
  editorial?: PersonalityEditorial;
  personality: Personality;
  countrySlug: string | null;
  onProfessionClick: (profession: string) => void;
  onContentUpdated?: () => void;
}

export function PersonalityHero({
  personality,
  editorial,
  countrySlug,
  onProfessionClick,
  onContentUpdated,
}: PersonalityHeroProps) {
  const { t, i18n } = useTranslation();
  // Tätigkeit(en) — activity layer, separate from the single Beruf (profession).
  // Stored as slugs; `roles` may not be in the generated row type yet, so read
  // it defensively. Prettify slug → label for display.
  const prettyRole = (slug: string) =>
    slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  // Imports stamp one fact into profession, roles and fields ("Activist",
  // "activist", "activism"); show each classification once.
  const roles = dedupeClassifications(
    personality.profession,
    ((personality as { roles?: string[] | null }).roles ?? []).filter(Boolean).map(prettyRole),
  );
  const fieldBadges = dedupeClassifications(
    personality.profession,
    personality.fields.filter((f) => !roles.some((r) => sameClassification(r, f))),
  );
  const lifespan = lifespanYears(personality.birth_date, personality.death_date);
  const professionKey = primaryProfession(personality.profession);
  const age = calculateAge(personality.birth_date, personality.death_date);
  // An age is only stated when it is a real one: age at death when the death
  // date is known, current age for the living. A historical figure with no
  // recorded death date has no age we can state — aging them against today is
  // what produced "434" on the professions pages.
  const ageLabel =
    age === null
      ? null
      : personality.death_date
        ? t('pages.personalities.ui.ageAtDeath', {
            defaultValue: 'Age at death: {{age}} years',
            age,
          })
        : personality.is_living !== true
          ? null
          : t('pages.personalities.ui.age', { defaultValue: 'Age: {{age}} years', age });
  const statusLabel =
    personality.is_living === true
      ? t('pages.personalities.ui.living', 'Living')
      : personality.is_living === false || personality.death_date
        ? t('pages.personalities.ui.historical', 'Historical')
        : // No "Born 1987" chip: the lifespan line under the name already says it.
          null;
  const nationalityLabel = localizedCountryName(
    personality.nationality,
    i18n.resolvedLanguage || i18n.language,
  );
  const chip = 'inline-flex items-center gap-1.5 text-13 no-underline';

  return (
    <div className="knowledge-personality-hero flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
      <div className="knowledge-personality-identity flex flex-col gap-6 sm:flex-row sm:items-center">
        <figure className="m-0 min-w-0">
          <Avatar className="knowledge-personality-portrait size-32 rounded-container md:size-44">
            <AvatarImage
              src={personality.image_url || ''}
              alt={personality.name}
              referrerPolicy="no-referrer"
              className="object-contain"
            />
            <AvatarFallback className="knowledge-personality-initials font-display text-display">
              {getInitials(personality.name)}
            </AvatarFallback>
          </Avatar>
          {personality.image_url && <PersonalityPortraitCredit imageUrl={personality.image_url} />}
        </figure>

        <div className="knowledge-personality-main min-w-0">
          <div className="knowledge-personality-name">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {personality.is_featured && (
                <span className="inline-flex items-center gap-1 text-13 text-muted-foreground">
                  <Star size={12} aria-hidden="true" />
                  {t('pages.personalities.ui.featured', 'Featured')}
                </span>
              )}
              <VerificationBadge status={personality.verification_status} />
            </div>

            <h1 className="m-0 font-display text-headline leading-none tracking-tight md:text-display">
              <Editable
                contentType="personalities"
                recordId={personality.id}
                field="name"
                value={personality.name}
                onSaved={onContentUpdated}
              >
                {personality.name}
              </Editable>
            </h1>
            {(lifespan.birth || personality.pronouns) && (
              <p className="mt-2 text-15 text-muted-foreground">
                {lifespan.birth && (
                  <span className="font-bold tabular-nums text-foreground">
                    {lifespan.death
                      ? `${lifespan.birth}–${lifespan.death}`
                      : // `born` is translated in every locale; the former
                        // `bornYear` key existed in none, so German pages read
                        // "Born 1947".
                        `${t('pages.personalities.ui.born', 'Born')} ${lifespan.birth}`}
                  </span>
                )}
                {lifespan.birth && personality.pronouns && <span aria-hidden="true"> · </span>}
                {personality.pronouns}
              </p>
            )}
          </div>
          <div className="knowledge-personality-meta mt-4 flex flex-wrap items-center gap-2">
            {personality.profession && professionKey && (
              <a
                href={`/personalities?profession=${encodeURIComponent(professionKey)}`}
                onClick={(e: React.MouseEvent) => {
                  e.preventDefault();
                  onProfessionClick(professionKey);
                }}
                className={`${chip} font-semibold text-foreground hover:underline`}
              >
                <Briefcase size={14} aria-hidden />
                {personalityProfessionLabel(
                  personality.profession,
                  t,
                  editorial?.translations.profession,
                )}
              </a>
            )}
            {roles.map((role) => (
              <span key={role} className={chip}>
                {personalityProfessionLabel(role, t)}
              </span>
            ))}
            {personality.nationality &&
              (countrySlug ? (
                <LocalizedLink
                  to={`/country/${countrySlug}`}
                  className={`${chip} text-foreground hover:underline`}
                >
                  <MapPin size={14} aria-hidden />
                  {nationalityLabel}
                </LocalizedLink>
              ) : (
                <span className={chip}>
                  <MapPin size={14} aria-hidden />
                  {nationalityLabel}
                </span>
              ))}
            {statusLabel && (
              <span className={`${chip} text-muted-foreground`}>
                {personality.is_living ? (
                  <Heart size={14} aria-hidden />
                ) : (
                  <Calendar size={14} aria-hidden />
                )}
                {statusLabel}
                {ageLabel && <span className="tabular-nums">· {ageLabel}</span>}
              </span>
            )}
          </div>

          {/* The summary is for recognition only: the short description.
              It used to fall back to the biography's first paragraph, which
              the Biography card then printed again directly below. */}
          {personality.description && (
            <Editable
              contentType="personalities"
              recordId={personality.id}
              field="description"
              value={personality.description}
              onSaved={onContentUpdated}
              fieldOverride={{ type: 'textarea' }}
              as="div"
              className="knowledge-personality-summary"
            >
              <PersonalityText
                value={personality.description}
                field="description"
                descriptionI18n={
                  (personality as unknown as Record<string, unknown>).description_i18n
                }
                editorial={editorial}
                className="knowledge-personality-summary max-w-reading text-body leading-relaxed text-muted-foreground"
              />
            </Editable>
          )}

          {fieldBadges.length > 0 && (
            <div className="knowledge-personality-fields mt-4 flex flex-wrap gap-2">
              {fieldBadges.map((field, index) => (
                <Badge key={index} variant="outline" className="text-xs">
                  {field}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="knowledge-personality-actions flex items-center gap-2">
        <ReportButton
          contentType="personalities"
          contentId={personality.id}
          contentName={personality.name}
        />
        <AdminEditButton
          contentType="personalities"
          contentId={personality.id}
          contentName={personality.name}
          currentData={personality as unknown as Record<string, unknown>}
          onSaved={() => window.location.reload()}
          exportable
        />
        <ShareMenu
          url={window.location.href}
          title={personality.name}
          text={
            localizedPersonalityField(
              personality.description,
              'description',
              i18n.resolvedLanguage || i18n.language || 'en',
              editorial,
              (personality as unknown as Record<string, unknown>).description_i18n,
            ).text || personality.name
          }
          entity={{
            entity_table: 'personalities',
            entity_id: personality.id,
            title: personality.name,
            subtitle: personality.profession
              ? personalityProfessionLabel(personality.profession, t)
              : null,
            image_url: personality.image_url ?? null,
            path: `/personalities/${personality.slug ?? personality.id}`,
          }}
        />
        {/* personality-link-checker marks a 404/410 website dead_link. */}
        {personality.website_url &&
          (personality as { website_status?: string | null }).website_status !== 'dead_link' && (
            <Button variant="outline" size="sm" asChild>
              <a href={personality.website_url} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={16} className="mr-2" />
                {t('pages.personalities.ui.website', 'Website')}
              </a>
            </Button>
          )}
      </div>
    </div>
  );
}

function RelatedContent({ personality }: { personality: Personality }) {
  const { t, i18n } = useTranslation();
  const { news, events, memorials, loading } = usePersonalityRelated(personality.id);

  if (loading) return null;
  if (news.length === 0 && events.length === 0 && memorials.length === 0) return null;

  return (
    <>
      {memorials.length > 0 && (
        <Card>
          <CardHeader className="knowledge-card-header">
            <CardTitle as="h2">{t('pages.personalities.detail.memorials', 'Memorials')}</CardTitle>
          </CardHeader>
          <CardContent className="knowledge-card-content">
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {memorials.map((m) => (
                <li key={m.id}>
                  <LocalizedLink
                    to={`/place/${m.slug}`}
                    className="card-lift-sm flex items-center gap-4 bg-card p-2 text-inherit no-underline rounded-container shadow-soft"
                  >
                    {m.image_url && (
                      <img
                        src={m.image_url}
                        srcSet={buildCfSrcSet(m.image_url, [56, 112, 168])}
                        sizes="56px"
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={(event) => event.currentTarget.removeAttribute('srcset')}
                        className="h-14 w-14 shrink-0 bg-muted object-cover"
                      />
                    )}
                    <p className="line-clamp-2 min-w-0 flex-1 text-13 font-bold">{m.name}</p>
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {news.length > 0 && (
        <Card>
          <CardHeader className="knowledge-card-header">
            <CardTitle as="h2">
              {t('pages.personalities.detail.inTheNews', 'In the news')}
            </CardTitle>
          </CardHeader>
          <CardContent className="knowledge-card-content">
            <ul className="flex flex-col">
              {news.map((n) => (
                <li key={n.id}>
                  <LocalizedLink
                    to={`/news/${n.slug}`}
                    className="-mx-2 flex items-start gap-4 border-b border-border-hairline px-2 py-4 text-inherit no-underline transition-colors hover:bg-surface-container"
                  >
                    {n.image_url && (
                      <img
                        src={n.image_url}
                        srcSet={buildCfSrcSet(n.image_url, [64, 128, 192])}
                        sizes="64px"
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={(event) => event.currentTarget.removeAttribute('srcset')}
                        className="h-16 w-16 shrink-0 bg-muted object-contain"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-13 font-bold">{n.title}</p>
                      <p className="mt-1 text-2xs text-muted-foreground">
                        {resolvePublisherName({ publisherName: n.publisher_name })
                          ? `${resolvePublisherName({ publisherName: n.publisher_name })} · `
                          : ''}
                        <time dateTime={n.published_at}>
                          {new Date(n.published_at).toLocaleDateString(i18n.language || 'en', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </time>
                      </p>
                    </div>
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {events.length > 0 && (
        <Card>
          <CardHeader className="knowledge-card-header">
            <CardTitle as="h2">
              {t('pages.personalities.detail.relatedEvents', 'Related events')}
            </CardTitle>
          </CardHeader>
          <CardContent className="knowledge-card-content">
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {events.map((e) => (
                <li key={e.id}>
                  <LocalizedLink
                    to={`/events/${e.slug ?? e.id}`}
                    className="card-lift-sm flex items-start gap-4 bg-card p-2 text-inherit no-underline rounded-container shadow-soft"
                  >
                    {e.image_url && (
                      <img
                        src={e.image_url}
                        srcSet={buildCfSrcSet(e.image_url, [56, 112, 168])}
                        sizes="56px"
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={(event) => event.currentTarget.removeAttribute('srcset')}
                        className="h-14 w-14 shrink-0 bg-muted object-contain"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-13 font-bold">{e.title}</p>
                      {e.start_date && (
                        <p className="mt-1 text-2xs text-muted-foreground">
                          <time dateTime={e.start_date}>
                            {new Date(e.start_date).toLocaleDateString(i18n.language || 'en', {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })}
                          </time>
                        </p>
                      )}
                    </div>
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  );
}

const players = {
  Spotify: { icon: Spotify, color: 'var(--color-green-600)' },
  YouTube: { icon: Youtube, color: 'var(--color-red-600)' },
  'Apple Music': { icon: Music, color: 'var(--color-rose-600)' },
  SoundCloud: { icon: Waves, color: 'var(--color-orange-600)' },
};

function PersonalityMedia({ personality }: { personality: Personality }) {
  const { t } = useTranslation();
  const [active, setActive] = useState<string>();
  const links = personality.social_links ?? {};
  const items = Object.entries(links).flatMap(([key, url]) => {
    const media = mediaKey.test(key) && personalityMedia(url);
    if (!media || typeof url !== 'string') return [];
    const title = links[mediaTitleKey(key)];
    return [{ ...media, url, key, title: typeof title === 'string' ? title.trim() : '' }];
  });
  if (!items.length) return null;
  const music = items.some((item) => !item.video);
  const videos = items.some((item) => item.video);
  const heading =
    music && videos
      ? t('pages.personalities.ui.listenWatch', 'Listen & watch')
      : music
        ? t('pages.personalities.ui.listen', 'Listen')
        : t('pages.personalities.ui.watch', 'Watch');
  return (
    <Card className="col-span-full min-w-0">
      <CardHeader className="knowledge-card-header">
        <CardTitle as="h2">{heading}</CardTitle>
      </CardHeader>
      <CardContent className="knowledge-card-content divide-y divide-border">
        {items
          .sort((a, b) => Number(a.video) - Number(b.video))
          .map(({ provider, src, video, url, key, title }) => {
            const kind = video
              ? links[mediaKindKey(key)] === 'trailer'
                ? t('pages.personalities.ui.trailer', 'Movie trailer')
                : t('common.video', 'Video')
              : t('pages.personalities.ui.playlist', 'Playlist');
            const label = title || personality.name;
            const caption = `${kind} · ${provider}`;
            const { icon: Icon, color } = players[provider];
            const open = active === key;
            return (
              <div key={key} className="py-2 last:pb-0 first:pt-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="group flex min-w-0 flex-1 items-center gap-2 sm:gap-4 rounded-element py-2 text-start focus-visible:outline-2 focus-visible:outline-ring"
                    aria-expanded={open}
                    onClick={() => setActive(open ? undefined : key)}
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-9 sm:size-11 shrink-0 place-items-center rounded-element text-white"
                      style={{ backgroundColor: color }}
                    >
                      <Icon size={24} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm sm:text-base font-semibold leading-snug [overflow-wrap:anywhere]">
                        {label}
                      </span>
                      <span className="block text-xs sm:text-sm text-muted-foreground">
                        {caption}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground transition-colors group-hover:bg-foreground group-hover:text-background group-aria-expanded:bg-foreground group-aria-expanded:text-background"
                    >
                      {open ? <X size={18} /> : <Play size={16} />}
                    </span>
                  </button>
                  <Button
                    asChild
                    variant="ghost"
                    size="icon"
                    className="shrink-0 text-muted-foreground"
                  >
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${label} · ${caption} ↗`}
                    >
                      <ExternalLink size={16} />
                    </a>
                  </Button>
                </div>
                {open && (
                  <iframe
                    title={`${label} · ${caption}`}
                    src={src}
                    className={
                      provider === 'YouTube'
                        ? 'my-2 w-full aspect-video min-h-[200px] rounded-container'
                        : 'my-2 w-full h-[380px] rounded-container'
                    }
                    allow="encrypted-media; fullscreen; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                )}
              </div>
            );
          })}
      </CardContent>
    </Card>
  );
}

export function PersonalityOverview({
  personality,
  editorial,
}: {
  personality: Personality;
  editorial?: PersonalityEditorial;
  /** Kept for callers; the inline-editable description moved to the hero. */
  onContentUpdated?: () => void;
}) {
  const { t } = useTranslation();
  const connection = publicConnection(editorial);
  return (
    <ScrollReveal direction="up">
      <div className="knowledge-personality-overview">
        {/* No "About" card: the short description is the hero summary, and
            printing it again here repeated it. */}
        {personality.bio && (
          <Card>
            <CardHeader className="knowledge-card-header">
              <CardTitle as="h2" id="personality-biography" className="scroll-mt-24">
                {t('pages.personalities.ui.biography', 'Biography')}
              </CardTitle>
            </CardHeader>
            <CardContent className="knowledge-card-content">
              <PersonalityText
                value={personality.bio}
                field="bio"
                editorial={editorial}
                completeOnly
                continueUrl={continuationUrl(
                  (personality as { wikipedia_url?: string | null }).wikipedia_url,
                  (personality as { wikidata_qid?: string | null }).wikidata_qid,
                )}
                className="max-w-reading text-foreground leading-relaxed"
              />
            </CardContent>
          </Card>
        )}

        <PersonalityMedia key={personality.id} personality={personality} />

        {connection && (
          <Card>
            <CardHeader className="knowledge-card-header">
              <CardTitle as="h2">
                {t('pages.personalities.ui.connectionTitle', 'LGBTIQ community connection')}
              </CardTitle>
            </CardHeader>
            <CardContent className="knowledge-card-content space-y-4">
              {connection.category &&
                !sameClassification(connection.category, personality.profession ?? '') && (
                  <p>
                    {t(
                      `pages.personalities.ui.${connection.category}`,
                      CONNECTION_LABELS[connection.category],
                    )}
                  </p>
                )}
              {connection.details &&
                connection.details.trim() !== personality.description?.trim() && (
                  <PersonalityText
                    value={connection.details}
                    field="lgbti_details"
                    editorial={editorial}
                    className="text-muted-foreground"
                  />
                )}
              <ul className="flex flex-col gap-1">
                {connection.sources.map((url) => (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-13 underline"
                    >
                      {new URL(url).hostname.replace(/^www\./, '')}
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {personality.achievements.length > 0 && (
          <Card>
            <CardHeader className="knowledge-card-header">
              <CardTitle as="h2">
                {t('pages.personalities.ui.achievements', 'Notable Achievements')}
              </CardTitle>
            </CardHeader>
            <CardContent className="knowledge-card-content">
              <ul className="flex flex-col gap-2">
                {personality.achievements.map((achievement, index) => (
                  <li key={index} className="flex items-start gap-2">
                    <div
                      className="bg-primary rounded-full mt-2 flex-shrink-0"
                      style={{ height: 8, width: 8 }}
                    />
                    <span className="text-muted-foreground">{achievement}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        <KnowledgeReferences kind="personalities" entityId={personality.id} />
        <RelatedContent personality={personality} />
        {/* "Similar Personalities" renders once, via <SimilarItems> in
            PersonalityDetail (discovery engine, public-indexed source). The old
            get_similar_personalities card was a second, unfiltered surface that
            surfaced duplicates + off-topic matches — removed. */}
      </div>
    </ScrollReveal>
  );
}

export function PersonalitySidebar({ personality }: { personality: Personality }) {
  const { t, i18n } = useTranslation();
  return (
    <ScrollReveal direction="up">
      <div className="knowledge-personality-facts">
        <Card>
          <CardHeader className="knowledge-card-header">
            <CardTitle as="h2">{t('pages.personalities.ui.lifeFacts', 'Life facts')}</CardTitle>
          </CardHeader>
          <CardContent
            style={{ flexDirection: 'column', gap: '0.75rem' }}
            className="knowledge-card-content flex"
          >
            {(() => {
              const range = formatPersonDateRange(
                personality.birth_date,
                personality.death_date,
                i18n.language || 'en',
              );
              return (
                <>
                  {personality.birth_date && (
                    <div className="flex items-center gap-4">
                      <Calendar size={16} className="text-muted-foreground" />
                      <div>
                        <p className="text-sm text-muted-foreground">
                          {t('pages.personalities.ui.born', 'Born')}
                        </p>
                        <p className="text-15">
                          <time dateTime={isoDateAttr(personality.birth_date) ?? undefined}>
                            {range.birth ?? personality.birth_date}
                          </time>
                        </p>
                      </div>
                    </div>
                  )}
                  {personality.death_date && (
                    <div className="flex items-center gap-4">
                      <Calendar size={16} className="text-muted-foreground" />
                      <div>
                        <p className="text-sm text-muted-foreground">
                          {t('pages.personalities.ui.died', 'Died')}
                        </p>
                        <p className="text-15">
                          <time dateTime={isoDateAttr(personality.death_date) ?? undefined}>
                            {range.death ?? personality.death_date}
                          </time>
                        </p>
                        {causeOfDeathLabel(personality.cause_of_death) && (
                          <p className="text-xs text-muted-foreground">
                            {t(
                              `pages.personalities.causes.${personality.cause_of_death}`,
                              causeOfDeathLabel(personality.cause_of_death)!,
                            )}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
            {/* Nationality and Profession are intentionally omitted here — both are shown
                prominently in the hero. Repeating them in this fact box was the source of the
                "actor three times / Canada twice" redundancy. The sidebar keeps only the
                date/place facts the hero doesn't carry. */}
            {personality.birth_place &&
              (() => {
                const p = personality as PersonalityWithBirthCity;
                const city = p.birth_city ?? null;
                const flag = city?.country?.flag_emoji ?? codeToFlagEmoji(city?.country?.code);
                const resolved = resolveHistoricalPlace({
                  historicalNames: city?.historical_names ?? [],
                  rawPlace: p.birth_place ?? null,
                  birthDate: p.birth_date ?? null,
                  currentName: city?.name ?? null,
                  currentNameDe: city?.name_de ?? null,
                  currentNameEn: city?.name_en ?? null,
                  currentCountry: city?.country?.name ?? null,
                  locale: (i18n.language || 'en').startsWith('de') ? 'de' : 'en',
                });
                // Drop the country suffix when it just repeats the nationality already shown in
                // the hero (e.g. nationality "Canada" + birth place "Halifax, Canada").
                const countryMatchesNationality =
                  resolved.country &&
                  personality.nationality &&
                  resolved.country.trim().toLowerCase() ===
                    personality.nationality.trim().toLowerCase();
                const display =
                  resolved.country && !countryMatchesNationality
                    ? `${resolved.name ?? p.birth_place}, ${resolved.country}`
                    : (resolved.name ?? p.birth_place);
                const today =
                  resolved.historical && city?.name
                    ? t('pages.personalities.ui.todayPlace', {
                        defaultValue: 'Today: {{place}}',
                        place: `${city.name}${city.country?.name ? ', ' + city.country.name : ''}`,
                      })
                    : null;
                return (
                  <div className="flex items-center gap-4">
                    <MapPin size={16} className="text-muted-foreground" />
                    <div>
                      <p className="text-sm text-muted-foreground">
                        {t('pages.personalities.ui.birthPlace', 'Birth Place')}
                      </p>
                      <p className="font-medium">
                        {flag && !resolved.historical && (
                          <span aria-hidden="true" className="mr-2">
                            {flag}
                          </span>
                        )}
                        {display}
                      </p>
                      {today && (
                        <p className="text-xs text-muted-foreground">
                          {flag && (
                            <span aria-hidden="true" className="mr-2">
                              {flag}
                            </span>
                          )}
                          {today}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}
            {personality.death_place &&
              (() => {
                const p = personality as PersonalityWithBirthCity;
                const city = p.death_city ?? null;
                const flag = city?.country?.flag_emoji ?? codeToFlagEmoji(city?.country?.code);
                const country = city?.country?.name ?? null;
                const display = country ? `${p.death_place}, ${country}` : p.death_place;
                return (
                  <div className="flex items-center gap-4">
                    <MapPin size={16} className="text-muted-foreground" />
                    <div>
                      <p className="text-sm text-muted-foreground">
                        {t('pages.personalities.ui.deathPlace', 'Death Place')}
                      </p>
                      <p className="font-medium">
                        {flag && (
                          <span aria-hidden="true" className="mr-2">
                            {flag}
                          </span>
                        )}
                        {display}
                      </p>
                    </div>
                  </div>
                );
              })()}
          </CardContent>
        </Card>

        {(['social', 'performer'] as const).map((category) => {
          const links = splitLinksByCategory(personality.social_links)[category];
          for (const key of Object.keys(links))
            if (mediaKey.test(key) || mediaMetadataPattern.test(key)) delete links[key];
          if (Object.keys(links).length === 0) return null;
          return (
            <Card key={category}>
              <CardHeader className="knowledge-card-header">
                <CardTitle as="h2">
                  {category === 'performer'
                    ? t('pages.personalities.ui.performerProfiles', 'Performer profiles')
                    : t('pages.personalities.ui.socialLinks', 'Social Links')}
                </CardTitle>
              </CardHeader>
              <CardContent className="knowledge-card-content">
                <SocialCards links={links} />
              </CardContent>
            </Card>
          );
        })}

        {personality.tags && personality.tags.length > 0 && (
          <Card>
            <CardHeader className="knowledge-card-header">
              <CardTitle as="h2" style={{ alignItems: 'center', gap: '0.5rem' }} className="flex">
                <Tag size={16} />
                {t('pages.personalities.ui.tags', 'Tags')}
              </CardTitle>
            </CardHeader>
            <CardContent className="knowledge-card-content">
              <TagChipRow tags={personality.tags} more="expand" />
            </CardContent>
          </Card>
        )}
      </div>
    </ScrollReveal>
  );
}
