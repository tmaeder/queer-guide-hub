import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { KnowledgePhoto } from '@/components/knowledge/KnowledgeSectionIntro';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '@/config/knowledgeCategoryPhotos';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '@/config/knowledgeEditorial';
import { showsCategoryPhotoOnTerm } from '@/config/knowledgeCategoryPhotos';
import { knowledgeSectionForTag } from '@/config/knowledgeSections';
import { KnowledgeReferences } from '@/components/knowledge/KnowledgeReferences';
import { useReferenceTaxonomy } from '@/hooks/useReferenceTaxonomy';
/**
 * /tags/:tagName — a glossary entry.
 *
 * Lifted out of the index page, which is the single biggest change here. Before
 * this, `/tags/bear-bar` mounted the whole index: it paged ~3,700
 * `unified_tags` rows plus ~5,000 category assignments plus the category tree,
 * blocked on `if (loading)`, then found the tag by a linear scan of that
 * corpus — with `fetchTagWithCategories` (two small queries, all the data
 * needed) as the *fallback* path. The whole-corpus load was a prerequisite for
 * rendering one term, and the correct fetch was the fallback.
 *
 * The shell is `SinglePage`, because src/config/singleModules.ts already
 * declares this type: `tag: { required: [1, 12, 7], … }`. The page used to
 * assemble its own layout, which is exactly what that spec exists to prevent.
 *
 * Notable absences, all deliberate:
 *
 * - Curated contextual photographs sit beside the editorial introduction.
 *   Other topics use a text-led opening or their published identity flag.
 * - **No relationship graph.** It rendered the whole *category's* graph, not
 *   this tag's neighbourhood, so the interchange band says the same thing more
 *   truthfully in 0 KB. The graph lives on /tags?view=graph.
 * - **No `quality_score`.** An internal editorial metric; printed next to a
 *   concept it reads as a judgement of the concept.
 * - **Module 12 (version history) is not here yet.** The content model marks it
 *   required, but `tag_change_log` is admin/moderator-only with no anon grant,
 *   so it cannot ship publicly without a redacted SECURITY DEFINER RPC.
 *   `ProvenanceLine` (spine S6) carries what is knowable today.
 */

import { useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Camera,
  CalendarDays,
  FileText,
  Flag,
  GitBranch,
  Info,
  Lightbulb,
  MapPin,
  Newspaper,
  PenLine,
  Shapes,
  ShoppingBag,
  Stethoscope,
  Users,
} from '@/components/icons';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { fetchTagWithCategories, type TagLegalSourceRow } from '@/hooks/usePageFetchers';
import { placeTagRedirect } from '@/lib/placeTagRedirects';
import { TagLegalSource } from '@/components/tags/TagLegalSource';
import { TagClinicalSource } from '@/components/tags/TagClinicalSource';
import { isUmbrellaRightsTag, rightTopicForTag, rightTopicHref } from '@/lib/rights/tagRightTopics';
import { TagSoftLawSource } from '@/components/tags/TagSoftLawSource';
import {
  LEGAL_SOURCE_TYPES,
  CLINICAL_SOURCE_TYPES,
  SOFT_LAW_SOURCE_TYPES,
} from '@/hooks/useTagSources';
import { buildTagJsonLd } from '@/lib/tags/tagJsonLd';
import type { CentralizedTag } from '@/hooks/useCentralizedTags';
import { useTagUsageBreakdown, totalUses } from '@/hooks/useTagUsageBreakdown';
import { useTagOntologyNetwork } from '@/hooks/useTagRelationships';
import { formatCount } from '@/lib/previewCount';
import { useTagReferenceLinks, useSubstanceInteractions } from '@/hooks/useTagRelationships';
import { useActiveStation } from '@/hooks/useActiveStation';
import { useMeta } from '@/hooks/useMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { useSafeMode } from '@/providers/SafeModeProvider';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useKinkFilterTerm } from '@/hooks/useKinkFilterTerms';
import { KinkTermPage } from '@/components/kink/KinkTermPage';
import { extractSections } from '@/lib/htmlSections';
import { getCategoryShortName } from '@/components/resources/categoryMeta';
import { PageContainer, SECTION_SCROLL_MARGIN } from '@/components/layout/PageContainer';
import {
  KnowledgeReadingLinks,
  type KnowledgeReadingLink,
} from '@/components/knowledge/KnowledgeReadingLinks';
import { SinglePage } from '@/components/transit/SinglePage';
import { RouteStrip, type RouteStation } from '@/components/transit/RouteStrip';
import { FactGrid, type Fact } from '@/components/transit/FactGrid';
import { StatLine } from '@/components/transit/StatLine';
import { ProvenanceLine } from '@/components/transit/ProvenanceLine';
import { SidebarCard, SidebarRow } from '@/components/transit/SidebarCard';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { TagDetailWithGate } from '@/components/age-gate/TagDetailWithGate';
import { GatedDetailFallback } from '@/components/safety/GatedDetailFallback';
import { useGatedEntityExists } from '@/hooks/useGatedEntityExists';
import { FollowTagButton } from '@/components/tags/FollowTagButton';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { TagPhotoAdminButton } from '@/components/tags/TagPhotoAdminButton';
import { ShareMenu } from '@/components/share/ShareMenu';
import { TagAliasesDisplay } from '@/components/tags/TagAliasesDisplay';
import { TagSafetyCallout } from '@/components/tags/TagSafetyCallout';
import { TagWikiContent } from '@/components/tags/TagWikiContent';
import { GlossaryLinkedProse, GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';
import { TagInterchange } from '@/components/tags/TagInterchange';
import { SubstanceInteractions } from '@/components/tags/SubstanceInteractions';
import { TagDiagnosticCodes } from '@/components/tags/TagDiagnosticCodes';
import { TagFlagBand } from '@/components/tags/TagFlagBand';
import { TagFigure } from '@/components/tags/TagFigure';
import { KnowledgeTopicMedia } from '@/components/knowledge/KnowledgeTopicMedia';
import { knowledgeTopicMediaForSlug } from '@/config/knowledgeTopicMedia';
import { SexRelationshipsPhoto } from '@/components/knowledge/SexRelationshipsPhoto';
import { sexRelationshipArticlePhoto } from '@/lib/sexRelationshipPhotos';
import { shouldShowTagFigure } from '@/lib/tags/tagFigureVisibility';
import { TagFlagRailCard } from '@/components/tags/TagFlagRailCard';
import { TagHankyCodeBand } from '@/components/tags/TagHankyCodeBand';
import { flagByTagSlug, flagsForIdentityTag, HANKY_CODE_TAG_SLUG } from '@/lib/flags';
import { TagLinkedContent } from '@/components/tags/TagLinkedContent';
import { StiProfile } from '@/components/tags/StiProfile';
import { TagMythFacts } from '@/components/tags/TagMythFacts';
import { TagWorkbooks } from '@/components/tags/TagWorkbooks';
import { TAG_DIAGRAMS } from '@/components/tags/tagDiagrams';
import { TagInfographics } from '@/components/tags/TagInfographics';
import { figuresForSlug } from '@/components/tags/infographics/registry';
import { useTagMedicalCodes, countMedicalCodes } from '@/hooks/useTagMedicalCodes';
import { useTagWorkbooks, countWorkbooks } from '@/hooks/useTagWorkbooks';
import { useStiProfile, useTagMythFacts } from '@/hooks/useStiProfile';
import { localizedField, type I18nMap } from '@/lib/localizeContent';

/** `entity_kind` is a classification, not a state — which is exactly what
 *  DetailMasthead's bordered ink status chip is for.
 *
 *  `concept` is deliberately absent: it is the default kind (`TagsIndex`
 *  falls back to it for every unclassified row), so a "CONCEPT" chip sat on
 *  most of the glossary saying nothing. An unmapped kind renders no chip. */
const ENTITY_KIND_LABELS: Record<string, string> = {
  venue_feature: 'Venue feature',
  practice: 'Practice',
  aesthetic: 'Aesthetic',
  // Kind axis of the 2026-08-29 recategorization program (20261006090000).
  // `descriptor` and `attribute` are omitted for the same reason as `concept`:
  // they are internal classification words, not something a reader looks for.
  place: 'Place',
  audience: 'Audience',
  person: 'Person',
};

/**
 * Label a citation by its host. `URL` throws on a malformed string and these
 * rows are operator-entered, so fall back to the raw value rather than letting
 * one bad row blank the whole rail.
 */
function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const EMPTY_DIAGRAMS: (typeof TAG_DIAGRAMS)[string] = [];

function isHtml(text: string): boolean {
  return /<[a-z][\s\S]*>/i.test(text);
}

function extractFacts(data: Record<string, unknown> | null | undefined): Fact[] {
  if (!data || typeof data !== 'object') return [];
  const out: Fact[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value == null || typeof value === 'object') continue;
    out.push({
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      value: String(value),
    });
    if (out.length >= 4) break;
  }
  return out;
}

/** One mark per section stop in the page's route strip. */
const STATION_ICONS: Record<string, typeof Info> = {
  about: Info,
  photo: Camera,
  flag: Flag,
  'hanky-code': Flag,
  codes: FileText,
  'sexual-health': Stethoscope,
  combinations: AlertTriangle,
  myths: Lightbulb,
  workbooks: PenLine,
  figure: Shapes,
  taxonomy: GitBranch,
  venues: MapPin,
  events: CalendarDays,
  news: Newspaper,
  shop: ShoppingBag,
  communities: Users,
};

export default function TagDetail() {
  const taxonomyRevision = useReferenceTaxonomy('pride_flag');

  const { t, i18n } = useTranslation();
  const { tagName } = useParams<{ tagName: string }>();
  const navigate = useLocalizedNavigate();
  const safeMode = useSafeMode();
  const ageAffirmation = useAgeAffirmation();

  const decoded = tagName ? decodeURIComponent(tagName) : '';
  const slug = decoded.toLowerCase();

  // Canonicalize slug case. The SPA equivalent of a 301: replace the URL so
  // back/forward and copy-paste land on the canonical form. Crawlers that do
  // not execute JS won't see a 301 status — accepted SPA trade-off.
  useEffect(() => {
    if (decoded && decoded !== slug) {
      navigate(`/tags/${encodeURIComponent(slug)}`, { replace: true });
    }
  }, [decoded, slug, navigate]);

  // Place-name tags leave /tags entirely: this slug names a city, country or district that
  // already has its own entity, so the tag page was a second page about the same place. See
  // src/lib/placeTagRedirects.ts for why `tag_slug_redirects` cannot carry this.
  //
  // A hard load never reaches React — public/_redirects answers it with a real 301, which is the
  // version crawlers and link equity need (verified live: a Function-routed path still gets the
  // static redirect). This covers the two cases those rules cannot see: client-side navigation
  // inside the SPA, and the /:lang/-prefixed paths, which `useLocalizedNavigate` re-prefixes.
  //
  // It runs BEFORE the query rather than after it: firing on the result would fetch a tag we are
  // about to leave, and would flash its page first.
  const placeRedirect = placeTagRedirect(slug);
  useEffect(() => {
    if (placeRedirect) navigate(placeRedirect, { replace: true });
  }, [placeRedirect, navigate]);

  const {
    data: tag,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['tag-detail', slug],
    enabled: !!slug && !placeRedirect,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => ((await fetchTagWithCategories(slug)) as CentralizedTag | null) ?? null,
  });

  // A sensitive tag is hidden from a signed-out reader, so `tag` is null for
  // them. If the slug is a kink & feature filter term and they confirmed 18+,
  // its parties and venues can still be listed (kink_filter_term serves
  // registry rows only, so this does not widen the glossary gate).
  const kinkTerm = useKinkFilterTerm(slug, !isLoading && !tag && ageAffirmation.affirmed);

  // `description_i18n` is the only translated field on this page.
  // `long_description` holds curated kinktionary/drgay bodies that the
  // pipeline deliberately never touches, so it stays English.
  const displayDescription = localizedField(
    tag?.description,
    (tag as { description_i18n?: unknown } | null | undefined)?.description_i18n as I18nMap,
    i18n.language,
  );

  // Same SPA-301 as the case fix above, for the case where the row we got back
  // is filed under a DIFFERENT slug than the URL asked for. Two ways that
  // happens: `fetchTagWithCategories` followed a merge redirect (/tags/rack →
  // risk-aware-consensual-kink), or it fell back to matching on display name.
  //
  // This only fires on a client-side navigation. A hard load of a merged slug
  // never reaches React — functions/_middleware.ts answers it with a real 301,
  // which is the version crawlers and link equity actually need. The two paths
  // have to agree, and the shared resolver they agree through is
  // resolve_tag_slug(): the SPA calls the RPC, the edge reads the same
  // tag_slug_redirects rows with the same status='active' constraint on the
  // target. Change one and you must change the other.
  useEffect(() => {
    if (tag?.slug && tag.slug !== slug) {
      navigate(`/tags/${encodeURIComponent(tag.slug)}`, { replace: true });
    }
  }, [tag?.slug, slug, navigate]);

  // Curated legal citations, for law tags only. `fetchTagWithCategories` attaches
  // them; the `CentralizedTag` cast above does not know about them, hence the
  // local widening — same shape as the `human_reviewed` read further down.
  // One fetch, two cards. `fetchTagWithCategories` returns every published row for
  // the tag; splitting here rather than issuing a second query keeps the page at
  // one round trip. The split is by source_type because "Source of law" and
  // "Clinical guidance" are different claims about different kinds of authority —
  // a clinical citation rendered under a legal heading misleads about both.
  const publishedSources = useMemo(
    () => (tag as { legal_sources?: TagLegalSourceRow[] } | null)?.legal_sources ?? [],
    [tag],
  );
  // ALLOWLISTS, not "everything that is not clinical". The legal set was a denylist
  // (`!== 'clinical_guideline'`), so adding `soft_law` to the publishable types would
  // have rendered the Yogyakarta Principles under "Source of law" — telling a reader
  // a state had bound itself to a document adopted by an experts' meeting, which is
  // the precise mislabel that type exists to prevent. Naming each set means the NEXT
  // type added cannot silently land on the legal card; it renders nowhere until
  // someone gives it a home, which is the safe direction to fail in.
  const legalSources = useMemo(
    () =>
      publishedSources.filter((s) =>
        (LEGAL_SOURCE_TYPES as readonly string[]).includes(s.source_type),
      ),
    [publishedSources],
  );
  const clinicalSources = useMemo(
    () =>
      publishedSources.filter((s) =>
        (CLINICAL_SOURCE_TYPES as readonly string[]).includes(s.source_type),
      ),
    [publishedSources],
  );
  const softLawSources = useMemo(
    () =>
      publishedSources.filter((s) =>
        (SOFT_LAW_SOURCE_TYPES as readonly string[]).includes(s.source_type),
      ),
    [publishedSources],
  );

  // Same query the GatedDetailFallback below runs — one shared hook, so the
  // title and the rendered page cannot disagree about whether this term exists.
  // React Query dedupes on the key, so the two observers cost one request.
  // Gated only on "the tag query has settled with nothing", which is the only
  // state where the answer changes anything.
  const {
    data: isGatedTag,
    isPending: gateUnresolved,
    fetchStatus: gateFetchStatus,
  } = useGatedEntityExists('tag', slug, !placeRedirect && !isLoading && (isError || !tag));
  // `isPending` alone is NOT "in flight". A DISABLED React Query sits at
  // status 'pending' forever, and this query is disabled for every signed-in
  // reader (the hook's own `!user`) — so keying the title on `isPending` would
  // pin a signed-in visitor's genuine 404 to "Loading" permanently. Only
  // `fetchStatus !== 'idle'` means a request is actually out.
  const gateIsPending = gateUnresolved && gateFetchStatus !== 'idle';

  const primary = tag?.categories?.find((c) => c.is_primary) ?? tag?.categories?.[0];
  const parentName = primary?.parent_name ?? undefined;
  const parentSlug = (primary as { parent_slug?: string | null } | undefined)?.parent_slug;
  const childName = primary?.level === 1 ? primary.name : undefined;
  // `/tags/c/:categorySlug` resolves CHILD slugs too (TagsIndex falls back to
  // scanning each parent's children), so the sub-category crumb is a real
  // destination — it just never carried the href.
  const childSlug = primary?.level === 1 ? primary.slug : undefined;
  // One topic path for every surface that names it — breadcrumbs, the hero
  // eyebrow, the Topic fact and "More terms in this topic" — so the page never
  // calls a topic one thing in one place and links somewhere else in another.
  // A term filed directly under a top-level topic used to get no path at all
  // while still being offered "More terms in this topic".
  const topicPath: { name: string; slug?: string }[] = useMemo(() => {
    if (!primary) return [];
    if (primary.level === 0) return [{ name: primary.name, slug: primary.slug }];
    return [
      ...(parentName ? [{ name: parentName, slug: parentSlug ?? undefined }] : []),
      ...(childName ? [{ name: childName, slug: childSlug }] : []),
    ];
  }, [primary, parentName, parentSlug, childName, childSlug]);

  const { data: usage } = useTagUsageBreakdown(tag?.id);
  // Same query (and cache entry) TagInterchange reads, so the strip can tell
  // whether the related-terms band will render at all.
  const { data: ontology } = useTagOntologyNetwork(tag?.id ?? null);
  const hasOntology = Boolean(
    ontology?.lines?.length || ontology?.narrower?.length || ontology?.related?.length,
  );
  // Fetched here as well as inside the band so the route strip and the rail can
  // both react to whether this term is coded at all. React Query dedupes the
  // request; the band owns the rendering.
  const { data: medicalCodes } = useTagMedicalCodes(tag?.id ?? null);
  const medicalCodeCount = countMedicalCodes(medicalCodes);
  // Same reason as the codes above: the strip needs the count, the band owns
  // the rendering, and React Query dedupes the two calls.
  const { data: interactions } = useSubstanceInteractions(tag?.id ?? null);
  const interactionCount = interactions?.length ?? 0;
  // Same count-fetch shape again: the page needs to know whether the STI and
  // myth/fact bands will render so their stations appear; the bands own the
  // rendering and React Query dedupes the duplicate requests.
  const { data: stiProfile } = useStiProfile(tag?.id ?? null);
  const hasStiProfile = !!stiProfile;
  const { data: mythFacts } = useTagMythFacts(tag?.id ?? null);
  const mythFactCount = mythFacts?.length ?? 0;
  // Count-fetch again, same reason: the strip and the rail need to know whether
  // this term carries an exercise before the band has rendered.
  const { data: tagWorkbooks } = useTagWorkbooks(tag?.id ?? null);
  const workbookCount = countWorkbooks(tagWorkbooks);
  const diagrams = useMemo(
    () => (tag ? (TAG_DIAGRAMS[tag.slug] ?? EMPTY_DIAGRAMS) : EMPTY_DIAGRAMS),
    [tag],
  );
  // Plain reference links (saferparty.ch on the substance terms, and anything
  // else editorial). Distinct from `legalSources` above, which is a legal
  // INSTRUMENT — official title, jurisdiction, adopted year — and earns its own
  // band. A reference is just a link, so it belongs in the Elsewhere rail next
  // to Wikipedia.
  const { data: referenceLinks } = useTagReferenceLinks(tag?.id ?? null);
  const references = referenceLinks ?? [];

  // Parses the document with the DOM, so it must not run in the render body.
  const wiki = useMemo(() => {
    const body = tag?.long_description?.trim();
    if (!body || !isHtml(body)) return null;
    return extractSections(body);
  }, [tag?.long_description]);

  /** Read from the EAGER registry, never from the lazy renderer. The station
   *  has to exist on first render — a strip that grows a stop once a chunk
   *  resolves points at nothing in the meantime. */
  const figures = useMemo(() => figuresForSlug(tag?.slug), [tag?.slug]);

  // Declared HERE rather than beside `meta` below, where it used to live,
  // because `stations` needs it and that memo runs first. Nothing between the
  // two positions reads it.
  const isAdult = useMemo(() => {
    const names = [
      ...(tag?.categories?.map((c) => c.name) ?? []),
      ...(tag?.categories?.map((c) => c.parent_name ?? null) ?? []),
    ];
    return names.some((n) => safeMode.isAdultCategory(n));
  }, [tag, safeMode]);

  // A term's own published photo wins over the shared topic photo and the
  // section article photo: it was chosen for this term, they for a family of
  // terms. Without this the static media hid the term's own image entirely.
  const ownPhotoVisible =
    Boolean(tag) &&
    shouldShowTagFigure({
      imageUrl: tag!.image_url,
      imageExplicit: tag!.image_explicit,
      pageAlreadyGated: isAdult,
      safeMode: safeMode.enabled,
      hasFigure: figures.length > 0,
    });
  const articlePhoto = ownPhotoVisible ? null : sexRelationshipArticlePhoto(tag?.slug ?? '');
  const topicMedia = ownPhotoVisible ? undefined : knowledgeTopicMediaForSlug(tag?.slug ?? '');
  const hasArticleMedia = Boolean(topicMedia || articlePhoto);
  const knowledgeSection = tag ? knowledgeSectionForTag(tag) : undefined;
  const primaryCategory =
    tag?.categories?.find((category) => category.is_primary) ?? tag?.categories?.[0];
  // A category photo illustrates the category, not the term. On sex, kink,
  // health and drug terms it reads as a claim about the term (green leaves on
  // PrEP, a glass of water on ketamine), so those pages show no photo unless
  // the term has its own.
  const categoryPhoto = !ownPhotoVisible && showsCategoryPhotoOnTerm(primaryCategory?.slug, isAdult)
    ? (primaryCategory?.slug && KNOWLEDGE_CATEGORY_PHOTOS[primaryCategory.slug]) ||
      KNOWLEDGE_PHOTOS_BY_SECTION[knowledgeSection?.id ?? 'culture']
    : null;
  const showPhoto = useMemo(
    () =>
      Boolean(tag) &&
      (hasArticleMedia ||
        shouldShowTagFigure({
          imageUrl: tag!.image_url,
          imageExplicit: tag!.image_explicit,
          pageAlreadyGated: isAdult,
          safeMode: safeMode.enabled,
          // Reuses the memo this page already keeps for its `figure` station.
          hasFigure: figures.length > 0,
        })),
    [tag, isAdult, safeMode.enabled, figures, hasArticleMedia],
  );

  /** The stations are the page's BANDS, with the wiki's own `<h2>`s as
   *  sub-stations under "About". A prose-only table of contents renders nothing
   *  on most terms — only a minority carry a `long_description` with headings —
   *  which is why the component this replaces bailed out below three headings
   *  and showed an empty sidebar the rest of the time. */
  const stations = useMemo<RouteStation[]>(() => {
    // Imported vocabulary bindings change with this external-store revision.
    void taxonomyRevision;

    // The gate has no section headings. Starting the scroll spy there would
    // overwrite an incoming chart fragment before the reader can open it.
    if (!tag || (isAdult && !ageAffirmation.affirmed)) return [];
    const s: RouteStation[] = [];
    if (tag.description || tag.long_description) {
      s.push({ id: 'about', title: t('tags.detail.about', 'About') });
      s.push(...(wiki?.sections ?? []).map((x) => ({ ...x, depth: 2 as const })));
    }
    // Right after About, matching where the band renders below. The condition
    // is `shouldShowTagFigure` rather than a re-derivation here, so the stop
    // cannot appear for a band that stands down (explicit under safe mode, or a
    // term that already carries a diagram).
    if (showPhoto && !hasArticleMedia) {
      s.push({ id: 'photo', title: t('tags.photo.eyebrow', 'Photograph') });
    }
    // Both flag presence and the hanky slug are synchronous TS data, so unlike
    // the async counts below they need no extra memo deps beyond `tag`.
    if (flagByTagSlug.has(tag.slug)) {
      s.push({ id: 'flag', title: t('tags.detail.flag.title', 'The flag') });
    }
    if (tag.slug === HANKY_CODE_TAG_SLUG) {
      s.push({ id: 'hanky-code', title: t('tags.detail.hanky.title', 'The code') });
    }
    if (medicalCodeCount > 0) {
      s.push({ id: 'codes', title: t('tags.detail.codes.title', 'Diagnostic codes') });
    }
    if (hasStiProfile) {
      s.push({ id: 'sexual-health', title: t('tags.sti.eyebrow', 'Sexual health') });
    }
    // Above the taxonomy on purpose. Someone on /tags/ghb who is about to
    // combine something needs this before they need the ontology.
    if (interactionCount > 0) {
      s.push({ id: 'combinations', title: t('tags.interactions.eyebrow', 'Combinations') });
    }
    for (const d of diagrams) {
      s.push({ id: d.id, title: t(`tags.diagrams.${d.id}`, d.title) });
    }
    if (mythFactCount > 0) {
      s.push({ id: 'myths', title: t('tags.myths.eyebrow', 'Check the facts') });
    }
    // Pushed HERE because the band renders here. useActiveStation derives the
    // active stop from document geometry, so this array's order must match the
    // JSX order below or the strip highlights the wrong stop while scrolling.
    if (workbookCount > 0) {
      s.push({ id: 'workbooks', title: t('tags.detail.workbooks.title', 'Exercises') });
    }
    // Immediately above the taxonomy, for the same reason as `combinations`:
    // a reader who can see the thing drawn does not need the ontology first.
    // Sub-stations only when there is more than one figure to disambiguate.
    if (figures.length > 0) {
      s.push({ id: 'figure', title: t('tags.detail.figure', 'Diagram') });
      if (figures.length > 1) {
        s.push(
          ...figures.map((f) => ({
            id: `figure-${f.id}`,
            title: t(f.titleKey, f.titleFallback),
            depth: 2 as const,
          })),
        );
      }
    }
    // Only when TagInterchange will render: it returns null for a term with
    // no parent, narrower or related terms, and a stop with no band behind it
    // jumped to nothing.
    if (hasOntology) {
      s.push({ id: 'taxonomy', title: t('tags.detail.relatedTerms', 'Related terms') });
    }
    if (usage?.venue_count) s.push({ id: 'venues', title: t('tags.detail.venues', 'Venues') });
    if (usage?.event_count) s.push({ id: 'events', title: t('tags.detail.events', 'Events') });
    if (usage?.news_count) s.push({ id: 'news', title: t('tags.detail.news', 'News') });
    if (usage?.marketplace_count) s.push({ id: 'shop', title: t('tags.detail.shop', 'Shop') });
    if (usage?.group_count) {
      s.push({ id: 'communities', title: t('tags.detail.communities', 'Communities') });
    }
    return s.map((x) => (x.depth === 2 ? x : { ...x, icon: STATION_ICONS[x.id] ?? Bookmark }));
    // medicalCodeCount belongs here: the codes RPC resolves AFTER the first
    // render, so omitting it would pin the strip to the pre-fetch value of 0
    // and the stop would never appear. interactionCount, hasStiProfile,
    // mythFactCount and workbookCount are the same shape.
  }, [
    tag,
    wiki,
    usage,
    medicalCodeCount,
    interactionCount,
    hasStiProfile,
    mythFactCount,
    workbookCount,
    diagrams,
    figures,
    showPhoto,
    hasArticleMedia,
    t,
    taxonomyRevision,
    hasOntology,
    isAdult,
    ageAffirmation.affirmed,
  ]);

  const { activeId, goToStation } = useActiveStation(stations);

  // ── Breadcrumbs ─────────────────────────────────────────────────────────
  // Published to the global bar rather than hand-rolled. The page used to
  // render its own <button> trail that called back into the index page's view
  // state, which is why the component took three `onSet*` props.
  const breadcrumbs = useMemo(() => {
    if (!tag) return null;
    return [
      { label: t('knowledge.title', 'Knowledge'), href: '/tags' },
      ...(knowledgeSection
        ? [
            {
              label: t(`knowledge.sections.${knowledgeSection.id}.label`, knowledgeSection.label),
              href: knowledgeSection.to,
            },
          ]
        : []),
      ...topicPath.slice(knowledgeSection ? -1 : 0).map((seg) => ({
        label: getCategoryShortName(seg.name),
        href: seg.slug ? `/tags/c/${seg.slug}` : undefined,
      })),
      { label: tag.name },
    ];
  }, [tag, topicPath, knowledgeSection, t]);
  useBreadcrumbs(breadcrumbs);

  // ── Meta ────────────────────────────────────────────────────────────────
  // `isAdult` is declared above, next to `showPhoto`, because `stations` needs
  // both and that memo runs before this point.

  const meta = useMemo(() => {
    // Mirror the render's three branches below. A single `!tag` test conflated
    // "still loading" with "no such tag", so a dead glossary URL published
    // `<title>Loading</title>` — and, worse, inherited NO `noIndex`, which only
    // existed on the resolved-tag branch. `useMeta` always emits a canonical
    // (falling back to `pathname`), so an unknown slug advertised itself as its
    // own canonical with no robots tag: an indexable soft 404, the same failure
    // that got merged slugs indexed before they were 301'd. `noIndex` is the
    // lever that shuts that off — the canonical cannot be suppressed here.
    if (placeRedirect || isLoading) {
      return { title: t('tags.detail.loading', 'Loading'), noIndex: true };
    }
    if (isError || !tag) {
      // `!tag` is TWO different pages for a signed-out reader, and titling both
      // "No such term" is the same wrong answer this page exists to stop
      // telling: the edge serves `<title>Sign in to view</title>` for a gated
      // term, then the SPA hydrated and overwrote it, so the reader ended up
      // with a tab, a bookmark and a history entry all denying a term that is
      // right there on screen. Observed on prod 2026-09-04 — page heading
      // "Sign in to view this term", tab "No such term | Queer Guide".
      //
      // While the gate check is still in flight we do not KNOW which page this
      // is, so say nothing definitive rather than guessing and flipping. Both
      // branches stay noIndex either way; only the words differ.
      if (gateIsPending) {
        return { title: t('tags.detail.loading', 'Loading'), noIndex: true };
      }
      return {
        title: isGatedTag
          ? t('safety.gatedDetail.tag.title', { defaultValue: 'Sign in to view this term' })
          : t('tags.detail.notFound.title', 'No such term'),
        noIndex: true,
      };
    }
    const longFirst = tag.long_description
      ?.trim()
      .split(/\n{2,}/)[0]
      ?.trim();
    const description =
      tag.description?.trim() ||
      tag.short_description?.trim() ||
      (longFirst ? longFirst.slice(0, 200) : '') ||
      `${tag.name} — Queer Guide glossary entry.`;
    // The live route is /tags/<slug>. This used to emit /resources/<slug>,
    // which public/_redirects 301s away — so every glossary page declared a
    // canonical pointing at a redirect and cancelled its own indexing. No
    // name-derived fallback: `unified_tags.slug` is NOT NULL, and a value with
    // spaces in it hard-404s at the Cloudflare edge.
    const jsonLd = buildTagJsonLd(
      {
        name: tag.name,
        slug: tag.slug,
        description,
        wikipedia_url: tag.wikipedia_url,
      },
      // All published rows, not just the legal half — buildTagJsonLd picks the
      // node type per row, and passing only `legalSources` would drop the citation
      // from every health tag.
      publishedSources,
    );
    return {
      title: tag.name,
      description,
      ogType: 'article' as const,
      canonicalPath: `/tags/${tag.slug}`,
      jsonLd,
      // One useMeta owns robots for this page. The age gate used to call its
      // own, and two of them racing on effect order is why the old page carried
      // a five-line comment about re-asserting noIndex from the parent.
      noIndex: tag.seo_indexable === false || isAdult,
      // Same rule as tagOgImage in functions/_lib/detail.ts: a link preview is
      // shown outside the age gate, so adult terms and explicit images keep the
      // site card.
      ogImage: !isAdult && !tag.image_explicit && tag.image_url ? tag.image_url : undefined,
    };
    // `publishedSources` MUST stay in this list. It arrives with the same fetch as
    // `tag`, but omitting it is the useMeta-freezing bug: the memo would keep the
    // first-computed jsonLd and publish a DefinedTerm with no `citation`.
    // `isLoading`/`isError` are load-bearing for the same reason: they gate the
    // two branches above, so leaving them out would pin the title to "Loading"
    // for the whole visit — exactly the bug this replaced.
    // `isGatedTag`/`gateIsPending` join them for exactly that reason: they
    // resolve AFTER the first render, so omitting them would freeze the title
    // at the pending value and never reach "Sign in to view this term".
  }, [
    tag,
    publishedSources,
    isAdult,
    placeRedirect,
    isLoading,
    isError,
    isGatedTag,
    gateIsPending,
    t,
  ]);
  useMeta(meta);

  // The navigation effect above runs after render. Keep that transition visually and semantically
  // neutral: the destination is known, so rendering the missing-tag branch in the meantime would
  // flash a false 404 and expose the wrong page title to assistive technology.
  if (placeRedirect) return null;

  if (isLoading) {
    return (
      <PageContainer>
        <TrackLoader label={t('tags.detail.loading', 'Loading')} />
      </PageContainer>
    );
  }

  if (isError || !tag) {
    const tagNotFound = (
      <PageContainer data-testid="tag-not-found" className="text-center">
        <h1 className="font-display text-display">
          {t('tags.detail.notFound.title', 'No such term')}
        </h1>
        <p className="mt-2 text-13 text-muted-foreground">
          {t('tags.detail.notFound.body', 'Nothing in the glossary is filed under')}{' '}
          <code className="bg-muted rounded-element px-1">/{decoded}</code>
        </p>
        <LocalizedLink
          to="/tags"
          className="mt-6 inline-block px-4 py-2 text-13 font-bold no-underline transition-colors hover:bg-foreground hover:text-background"
        >
          {t('tags.detail.notFound.browse', 'Browse the glossary')}
        </LocalizedLink>
      </PageContainer>
    );
    // `!tag` is NOT the same thing as "no such term" for a signed-out reader.
    // `unified_tags_public_gated_read` hides a sensitive term until an editor
    // reviews it, so `fetchTagWithCategories` returns null and this branch used
    // to publish "Nothing in the glossary is filed under /footjob" about 101
    // active terms that are filed, and that a signed-in reader sees in full.
    // Same wrong answer the safety layer already fixed for places, same fix:
    // ask the anon-safe boolean RPC whether a gated row exists here first.
    // `noIndex` is unchanged either way — a sign-in gate must not be indexed.
    if (kinkTerm.data) return <KinkTermPage term={kinkTerm.data} />;
    if (kinkTerm.isLoading && kinkTerm.fetchStatus !== 'idle') {
      return (
        <PageContainer>
          <TrackLoader label={t('tags.detail.loading', 'Loading')} />
        </PageContainer>
      );
    }
    return <GatedDetailFallback entityType="tag" slug={slug} notFound={tagNotFound} />;
  }

  // The tagged-items total is not repeated here: "Where it appears" in the
  // rail breaks it down and the closing Explore panel states it once more as
  // the reason to follow the search link.
  const facts: Fact[] = [
    ...(topicPath.length
      ? [
          {
            label: t('tags.detail.factTopic', 'Topic'),
            value: (
              <>
                {topicPath.map((seg, i) => (
                  <span key={seg.slug ?? seg.name}>
                    {i > 0 && ' › '}
                    {seg.slug ? (
                      <LocalizedLink to={`/tags/c/${encodeURIComponent(seg.slug)}`}>
                        {getCategoryShortName(seg.name)}
                      </LocalizedLink>
                    ) : (
                      getCategoryShortName(seg.name)
                    )}
                  </span>
                ))}
              </>
            ),
          },
        ]
      : []),
    ...extractFacts(tag.scientific_data),
  ];

  const stats = [
    { key: 'venues', label: t('tags.detail.venues', 'Venues'), value: usage?.venue_count ?? 0 },
    { key: 'events', label: t('tags.detail.events', 'Events'), value: usage?.event_count ?? 0 },
    { key: 'news', label: t('tags.detail.news', 'News'), value: usage?.news_count ?? 0 },
    { key: 'shop', label: t('tags.detail.shop', 'Shop'), value: usage?.marketplace_count ?? 0 },
    {
      key: 'communities',
      label: t('tags.detail.communities', 'Communities'),
      value: usage?.group_count ?? 0,
    },
  ].filter((s) => s.value > 0);

  const showExplore = hasOntology || totalUses(usage) > 0;
  const rightTopic = rightTopicForTag(tag.slug);
  const hasLegalSource = legalSources.some((source) => source.official_title && source.source_url);
  const hasSources = Boolean(
    hasLegalSource ||
    rightTopic ||
    isUmbrellaRightsTag(tag.slug) ||
    clinicalSources.some((source) => source.official_title && source.source_url) ||
    references.length ||
    tag.wikipedia_url ||
    tag.wikidata_id,
  );
  const readingLinks: KnowledgeReadingLink[] = [];
  if (hasStiProfile) {
    readingLinks.push({ href: '/tags/sti-guide', label: t('stiGuide.title', 'The STI guide') });
  }
  if (interactionCount > 0) {
    readingLinks.push({
      href: '/tags/interactions',
      label: t('interactions.title', 'Drug interaction chart'),
    });
  }
  if (hasLegalSource || rightTopic || isUmbrellaRightsTag(tag.slug)) {
    readingLinks.push({
      href: rightTopic ? rightTopicHref(rightTopic) : '/tags/rights-by-country',
      label: t('header.nav.rightsByCountry', 'Rights by country'),
    });
  }
  if (hasSources) {
    readingLinks.push({
      href: '#term-sources',
      label: t('knowledge.sources', 'Sources and references'),
    });
  }
  if (tag.long_description) {
    readingLinks.push({ href: '#about', label: t('knowledge.fullEntry', 'Read the full entry') });
  }
  if (readingLinks.length < 3) {
    const categorySlug = topicPath[topicPath.length - 1]?.slug;
    readingLinks.push({
      href: categorySlug ? `/tags/c/${encodeURIComponent(categorySlug)}` : '/tags',
      label: categorySlug
        ? t('knowledge.moreTerms', 'More terms in this topic')
        : t('knowledge.glossary', 'Browse the glossary'),
    });
  }

  const reading = (
    <>
      {stations.length > 1 && (
        <RouteStrip
          stations={stations}
          activeId={activeId}
          onNavigate={goToStation}
          orientation="horizontal"
          appearance="reading"
          label={t('tags.detail.sections', 'Sections')}
          className="knowledge-section-nav"
        />
      )}

      {tag.long_description && (
        <section id="about" className={`${SECTION_SCROLL_MARGIN} knowledge-bento-prose`}>
          {wiki ? (
            <div>
              <TagWikiContent html={wiki.htmlWithIds} currentSlug={tag.slug} />
            </div>
          ) : tag.long_description ? (
            <GlossaryLinkedProse
              text={tag.long_description}
              currentSlug={tag.slug}
              className="qg-cms-body"
            />
          ) : null}
        </section>
      )}
    </>
  );

  const clinicalModules = (
    <>
      <TagDiagnosticCodes tagId={tag.id} />

      {hasStiProfile && (
        <div id="sexual-health" className="scroll-mt-24">
          <StiProfile tagId={tag.id} tagName={tag.name} />
        </div>
      )}
    </>
  );
  const clinicalAfterHanky = tag.slug === HANKY_CODE_TAG_SLUG;
  const readingTail = (
    <>
      {!hasArticleMedia && (
        <TagFigure
          slug={tag.slug}
          name={tag.name}
          imageUrl={tag.image_url}
          imageAlt={tag.image_alt}
          imageSource={tag.image_source}
          imageLicense={tag.image_license}
          imageAttribution={tag.image_attribution}
          imageExplicit={tag.image_explicit}
          pageAlreadyGated={isAdult}
          safeMode={safeMode.enabled}
        />
      )}
      <TagFlagBand tagSlug={tag.slug} />
      {!clinicalAfterHanky && clinicalModules}
    </>
  );

  const sourceDetails = (
    <div
      id="term-sources"
      tabIndex={-1}
      className={`knowledge-topic-sources ${SECTION_SCROLL_MARGIN}`}
    >
      <h2>{t('knowledge.sources', 'Sources and references')}</h2>
      {/* Above "Elsewhere" on purpose: the law a term comes from outranks
            "you can also read about this on Wikipedia". Sits alongside the
            diagnostic-codes pointer below — a term is either clinical or legal,
            so in practice only one of the two ever renders. */}
      <TagLegalSource sources={legalSources} tagSlug={tag.slug} />
      <TagClinicalSource sources={clinicalSources} />
      <TagSoftLawSource sources={softLawSources} />

      {/* The flag an identity HAS (lesbian → lesbian flag). The tag that IS a
            flag gets the full band in the body instead — never both. */}
      {hasArticleMedia && <TagFlagRailCard tagSlug={tag.slug} />}

      {(tag.wikipedia_url ||
        tag.wikidata_id ||
        medicalCodeCount > 0 ||
        workbookCount > 0 ||
        references.length > 0) && (
        <SidebarCard title={t('tags.detail.elsewhere', 'Elsewhere')}>
          {/* An in-page anchor rather than the codes themselves: the rail is
                240px and the band has four groups. This row is a pointer, not a
                second copy. */}
          {medicalCodeCount > 0 && (
            <SidebarRow
              label={t('tags.detail.codes.title', 'Diagnostic codes')}
              value={<a href="#codes">{medicalCodeCount}</a>}
            />
          )}
          {/* Same pointer convention — the band is in the body, this is a
                count that jumps to it. */}
          {workbookCount > 0 && (
            <SidebarRow
              label={t('tags.detail.workbooks.title', 'Exercises')}
              value={<a href="#workbooks">{workbookCount}</a>}
            />
          )}
          {tag.wikipedia_url && (
            <SidebarRow
              label="Wikipedia"
              value={
                <a href={tag.wikipedia_url} target="_blank" rel="noopener noreferrer">
                  {t('tags.detail.readThere', 'Read')}
                </a>
              }
            />
          )}
          {tag.wikidata_id && (
            <SidebarRow
              label="Wikidata"
              value={
                <a
                  href={`https://www.wikidata.org/wiki/${tag.wikidata_id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {tag.wikidata_id}
                </a>
              }
            />
          )}
          {/* Reference links with no dedicated column — saferparty.ch on the
                substance terms. The label is the URL's host rather than
                `claim_summary`, so nothing the RPC did not vet gets printed. */}
          {references.map((s) => (
            <SidebarRow
              key={s.source_url}
              label={sourceHost(s.source_url)}
              value={
                <a href={s.source_url} target="_blank" rel="noopener noreferrer">
                  {t('tags.detail.readThere', 'Read')}
                </a>
              }
            />
          ))}
        </SidebarCard>
      )}
      <ProvenanceLine
        compact
        addedBy={
          (tag as { human_reviewed?: boolean | null }).human_reviewed
            ? t('tags.detail.editors', 'Queer Guide editors')
            : undefined
        }
        addedAt={tag.created_at}
        // Passing null when the term is unverified is the point: the component
        // then prints "Not independently checked yet", which is the honest
        // rendering and needs no extra prop.
        checkedAt={
          (tag as { verification_status?: string | null }).verification_status === 'verified'
            ? ((tag as { last_verified_at?: string | null }).last_verified_at ?? null)
            : null
        }
        correctHref="/contact"
      />
    </div>
  );

  const body = (
    <>
      <KnowledgeReferences kind="unified_tags" entityId={tag.id} />
      <TagHankyCodeBand tagSlug={tag.slug} />
      {clinicalAfterHanky && clinicalModules}

      {interactionCount > 0 && (
        <div id="combinations" className="scroll-mt-24">
          <SubstanceInteractions tagId={tag.id} tagName={tag.name} />
        </div>
      )}

      {diagrams.map((d) => (
        <div key={d.id} id={d.id} className="scroll-mt-24">
          <d.Component />
        </div>
      ))}

      {mythFactCount > 0 && (
        <div id="myths" className="scroll-mt-24">
          <TagMythFacts tagId={tag.id} tagName={tag.name} />
        </div>
      )}

      {/* Owns its own `#workbooks` id, like TagDiagnosticCodes, and renders
          null when the term carries no exercise. Its position here must match
          the `workbooks` push in `stations` above. */}
      <TagWorkbooks tagId={tag.id} />

      {/* Directly above <TagInterchange>, which IS the #taxonomy section. This
          pairing is load-bearing: the `figure` station is pushed immediately
          before `taxonomy` in `stations` above, and useActiveStation derives
          the active stop from document order, so moving one without the other
          desynchronises the route strip from the page. */}
      <TagInfographics slug={tag.slug} pageAlreadyGated={isAdult} />

      {sourceDetails}

      {/* Everything after the definition and its evidence is onward
          exploration: related terms first, then what in the guide carries the
          tag. One labelled, deliberately quieter region instead of several
          competing navigation layers. Wrapping does not change document order,
          so the route strip's station order still matches. */}
      <section
        aria-labelledby={showExplore ? 'tag-explore' : undefined}
        className={showExplore ? 'knowledge-bento-exploration grid gap-8' : 'contents'}
      >
        {showExplore && (
          <p id="tag-explore" className="sr-only">
            {t('tags.detail.explore', 'Explore from here')}
          </p>
        )}
        <TagInterchange tagId={tag.id} tagName={tag.name} />

        <TagLinkedContent
          tagId={tag.id}
          tagName={tag.name}
          tagSlug={tag.slug}
          totals={
            usage
              ? { venues: usage.venue_count, events: usage.event_count, news: usage.news_count }
              : undefined
          }
        />
      </section>
    </>
  );

  const rail = (
    <div className="knowledge-term-details">
      <div className="knowledge-topic-context">
        {facts.length > 0 && <FactGrid facts={facts} />}
        <TagAliasesDisplay tagId={tag.id} />
      </div>
      <div className="knowledge-topic-resources">
        <KnowledgeReadingLinks
          links={[
            ...(articlePhoto
              ? [
                  {
                    href: '/tags/sex-relationships',
                    label: t('knowledge.sexRelationships', 'Sex & relationships'),
                  },
                ]
              : []),
            ...readingLinks.filter((link) => link.href !== '#about').slice(0, 3),
          ]}
        />
        {stats.length > 0 && (
          <SidebarCard title={t('tags.detail.whereItAppears', 'Where it appears')}>
            {/* Plain labels: StatLine keys its rows by `label`, so it takes a
              string. The RouteStrip above the body is the page's navigation —
              duplicating it as anchors here would give the reader two
              competing ways to reach the same band. */}
            <StatLine
              stats={stats.map((s) => ({
                label: s.label,
                value: formatCount(s.value, i18n.resolvedLanguage || i18n.language),
              }))}
            />
          </SidebarCard>
        )}
      </div>
    </div>
  );

  const footer = (
    <section aria-labelledby="tag-end-of-line" className="knowledge-bento-closing">
      <p className={'hidden'}>{t('tags.endOfLine.eyebrow', 'End of line')}</p>
      <h2 id="tag-end-of-line" className="mt-1 font-display text-headline leading-tight">
        {t('tags.detail.everythingTagged', 'Everything tagged {{name}}', { name: tag.name })}
      </h2>
      <p className={'mt-2 max-w-reading text-body leading-relaxed text-muted-foreground'}>
        {t(
          'tags.detail.everythingTaggedBodyFormatted',
          '{{formattedCount}} items across the guide carry this tag.',
          {
            count: totalUses(usage),
            formattedCount: formatCount(totalUses(usage), i18n.resolvedLanguage || i18n.language),
          },
        )}
      </p>
      <LocalizedLink
        to={`/search?tags=${encodeURIComponent(tag.slug)}`}
        className={
          'mt-4 inline-flex min-h-11 items-center gap-2 text-body font-bold underline underline-offset-4 hover:text-muted-foreground'
        }
      >
        <TransitIcon name="search" size={22} />
        {t('tags.detail.searchTagged', 'Search everything tagged {{name}}', { name: tag.name })}
      </LocalizedLink>

      {/* The embedding-similarity pool ("More on this line") is gone from this
          page: at its 0.70 floor it published pairs like Tickler↔God as if
          they were related terms. Related terms are the curated, typed
          `tag_relations` rendered by TagInterchange; the pool stays as an
          internal candidate signal for that ontology, never a display. */}
    </section>
  );

  return (
    <TagDetailWithGate
      isAdult={isAdult}
      affirmed={ageAffirmation.affirmed}
      onDecline={() => navigate('/tags')}
    >
      <KnowledgeHeader section={knowledgeSection?.id} compact intro={<></>} />
      <SinglePage
        type="tag"
        layout="editorial"
        className="max-sm:px-0"
        reading={tag.long_description || stations.length > 1 ? reading : undefined}
        readingTail={readingTail}
        title={tag.name}
        status={
          ENTITY_KIND_LABELS[(tag as { entity_kind?: string }).entity_kind ?? ''] ?? undefined
        }
        density={hasArticleMedia ? 'compact' : 'dense'}
        headerMedia={
          hasArticleMedia ? (
            <section
              id="photo"
              aria-label={
                topicMedia?.kind === 'video'
                  ? t('common.video', 'Video')
                  : t('tags.photo.eyebrow', 'Photograph')
              }
              className={`${SECTION_SCROLL_MARGIN} h-full w-full`}
            >
              {topicMedia ? (
                <KnowledgeTopicMedia media={topicMedia} priority />
              ) : articlePhoto ? (
                <SexRelationshipsPhoto
                  photo={articlePhoto}
                  alt={t(`sexRelationships.photos.${articlePhoto}`)}
                  priority
                  sizes="(min-width: 1024px) 40vw, 100vw"
                />
              ) : null}
            </section>
          ) : flagsForIdentityTag(tag.slug).length > 0 ? (
            <div className="knowledge-flag-context">
              <TagFlagRailCard tagSlug={tag.slug} />
            </div>
          ) : categoryPhoto ? (
            <KnowledgePhoto photo={categoryPhoto} priority />
          ) : undefined
        }
        lead={
          displayDescription ? (
            <span
              id={!tag.long_description ? 'about' : undefined}
              className={SECTION_SCROLL_MARGIN}
            >
              <GlossaryLinkedText text={displayDescription} currentSlug={tag.slug} />
            </span>
          ) : !tag.long_description ? (
            t('tags.detail.noDefinition', 'No definition has been written for this term yet.')
          ) : undefined
        }
        tags={
          tag.is_sensitive ? (
            <TagSafetyCallout
              isSensitive={tag.is_sensitive}
              topics={(tag as { sensitive_topics?: string[] | null }).sensitive_topics}
            />
          ) : undefined
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <FollowTagButton tagId={tag.id} tagName={tag.name} tagSlug={tag.slug} />
            <ShareMenu
              url={window.location.href}
              title={tag.name}
              entity={{
                entity_table: 'unified_tags',
                entity_id: tag.id,
                title: tag.name,
                subtitle: t('tags.hero.eyebrow', 'Glossary'),
                path: `/tags/${tag.slug}`,
                // Adult or sensitive glossary terms travel as a title-only
                // card; the tag page enforces its own age/sign-in gate.
                gated: isAdult || Boolean(tag.is_sensitive),
              }}
            />
            <AdminEditButton
              contentType="unified_tags"
              contentId={tag.id}
              contentName={tag.name}
              currentData={tag as unknown as Record<string, unknown>}
              exportable
            />
            <TagPhotoAdminButton
              tagId={tag.id}
              tagName={tag.name}
              tagSlug={tag.slug}
              hasPhoto={Boolean(tag.image_url)}
            />
          </div>
        }
        body={body}
        rail={rail}
        footer={footer}
      />
    </TagDetailWithGate>
  );
}
