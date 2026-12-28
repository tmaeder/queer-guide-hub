import { JevReviewStatus } from "./JevReviewStatus";
import { useState } from "react";
import { ExternalLink, RefreshCw, SkipForward } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { StructuredValue } from "@/components/admin/triage/StructuredDataView";
import { useAdminShell } from "@/components/admin/shell/AdminShell";
import {
  useReviewCase,
  useRetryReviewResearch,
  reviewCaseInfo,
} from "@/hooks/useReviewCase";
import { useReviewContext } from "@/hooks/useReviewContext";
import type { ReviewDecision, ReviewItem } from "@/hooks/useAdminReview";
import {
  cityResearchExplanation,
  reviewHttpUrl,
  reviewBlockerAction,
} from "./reviewEvidence";
import { VenueMatchPanel, type VenueMatchSelection } from "./VenueMatchPanel";
import { CityIdentityContext } from "./CityIdentityContext";
import { CityIdentityReview } from "./CityIdentityReview";
import { BusinessMergeContext } from "./BusinessMergeContext";
import { ReviewImage } from "./ReviewMedia";
import { HistoricalAidsChEvidence } from "./HistoricalAidsChEvidence";

type Props = {
  item: ReviewItem;
  busy: boolean;
  error?: string;
  onDecision: (decision: ReviewDecision) => void;
  onSkip: () => void;
  onBack: () => void;
  onEditingChange?: (editing: boolean) => void;
  decisionPending?: boolean;
};
const timestamp = (value: unknown) =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Date(value)
    : null;
const date = (value: unknown) =>
  timestamp(value)?.toLocaleString() ?? "Not recorded";
const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const asList = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(asObject) : [];
const flaggedArtwork = (member: ReviewItem) => {
  const evidence = asObject(member.meta.evidence);
  return [evidence.url, ...asList(evidence.images).map((image) => image.url)]
    .map(reviewHttpUrl)
    .filter((url): url is string => !!url);
};
const venueResearchReasons = new Map([
  [
    "missing_action_candidate",
    "Research found no verified catalogue match for this event.",
  ],
  [
    "missing_source",
    "Research found no source that confirms the physical venue.",
  ],
  ["missing_source_url", "Research has no usable event source link."],
  [
    "source_unavailable",
    "The event source could not be reached during research.",
  ],
  [
    "insufficient_confidence",
    "Research found a possible match and needs more evidence to verify it.",
  ],
  [
    "conflicting_identity",
    "The sources disagree about the venue’s identity or location.",
  ],
]);
function SourceLink({ value, label }: { value: unknown; label: string }) {
  const url = reviewHttpUrl(value);
  return url ? (
    <a
      className="no-underline inline-flex min-h-8 items-center gap-2 text-sm underline-offset-4 hover:underline"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
      <ExternalLink size={14} />
    </a>
  ) : null;
}
function EventCategoryContext({ member }: { member: ReviewItem }) {
  const context = useReviewContext(member);
  const event = context.data?.record;
  const suggestion = asObject(asObject(member.meta.evidence).inference);
  const confidence = suggestion.confidence;
  const description =
    typeof event?.description === "string" ? event.description.trim() : "";
  return (
    <section
      aria-label="Event category evidence"
      className="mt-2 space-y-2 bg-muted/40 p-2"
    >
      <h4 className="text-sm font-semibold">Event category evidence</h4>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Current category</dt>
          <dd className="font-medium">
            {typeof event?.event_type === "string"
              ? event.event_type
              : "Unavailable"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Classifier suggestion</dt>
          <dd className="font-medium">
            {typeof suggestion.event_type === "string"
              ? suggestion.event_type
              : "Unavailable"}
            {typeof confidence === "number" &&
              Number.isFinite(confidence) &&
              confidence >= 0 &&
              confidence <= 1 &&
              ` · ${Math.round(confidence * 100)}% confidence at detection`}
          </dd>
        </div>
      </dl>
      {description ? (
        <div>
          <p className="text-xs font-medium">Current event description</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
            {description}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {context.isFetching
            ? "Loading the current description…"
            : "Current description unavailable."}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Check the event source for the main activity. A venue type, organizer
        name or supporting activity can influence the classifier suggestion.
      </p>
    </section>
  );
}
function NewsEntityLinkContext({ member }: { member: ReviewItem }) {
  const context = useReviewContext(member);
  const article = context.data?.record;
  const verdict = asObject(article?.quality_decision);
  const hintFields: Record<string, string> = {
    city: "linkedCities",
    country: "linkedCountries",
    personality: "linkedPersonalities",
    organisation: "linkedOrganisations",
  };
  const hints = verdict[hintFields[member.content_type ?? ""]];
  const names = Array.isArray(hints)
    ? hints
        .filter(
          (value): value is string =>
            typeof value === "string" && !!value.trim(),
        )
        .slice(0, 10)
    : [];
  const body =
    typeof article?.content === "string"
      ? article.content.replace(/\s+/g, " ").trim()
      : "";
  const mention = body
    .toLocaleLowerCase()
    .indexOf(member.title.toLocaleLowerCase());
  const start = Math.max(0, mention - 160);
  const snippet = body.slice(start, start + 420);
  return (
    <section
      aria-label="Article and entity proposal"
      className="space-y-2 rounded-element bg-muted/40 p-2"
    >
      <h4 className="text-sm font-semibold">Article and entity proposal</h4>
      {article ? (
        <>
          <p className="break-words text-sm font-medium">
            {String(article.title ?? "")}
          </p>
          <SourceLink value={article.url} label="Open original article" />
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-muted-foreground">
                Suggested {member.content_type ?? "entity"}
              </dt>
              <dd className="break-words">{member.title}</dd>
            </div>
            {!!names.length && (
              <div>
                <dt className="text-muted-foreground">
                  Names extracted by the model
                </dt>
                <dd className="break-words">{names.join(" · ")}</dd>
              </div>
            )}
          </dl>
          {snippet && (
            <div>
              <p className="text-xs font-medium">
                {mention >= 0
                  ? "Text around the suggested name"
                  : "Article excerpt"}
              </p>
              <p className="mt-2 break-words text-sm leading-relaxed text-muted-foreground">
                {start > 0 ? "…" : ""}
                {snippet}
                {start + snippet.length < body.length ? "…" : ""}
              </p>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {context.isFetching
            ? "Loading article details…"
            : "Article details are unavailable."}
        </p>
      )}
    </section>
  );
}
export function ReviewCaseDetail({
  item,
  busy,
  error,
  onDecision,
  onSkip,
  onEditingChange,
  decisionPending = busy,
}: Props) {
  const info = reviewCaseInfo(item);
  const query = useReviewCase(info.id);
  const retry = useRetryReviewResearch();
  const { openEditor } = useAdminShell();
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [venueSelection, setVenueSelection] = useState<
    (VenueMatchSelection & { fingerprint: string }) | null
  >(null);
  const notes = "";
  const [automationOpen, setAutomationOpen] = useState(false);
  const data = query.data;
  const members = data?.members ?? [];
  const research = data?.research;
  const outcome = research?.outcome ?? {};
  const researchReason =
    typeof outcome.reason === "string" ? outcome.reason : undefined;
  const venueReason =
    info.family === "venue" && researchReason
      ? venueResearchReasons.get(researchReason)
      : undefined;
  const liveItem = data?.item;
  const stage = liveItem
    ? reviewCaseInfo(liveItem).stage
    : outcome.decision_ready
      ? "ready"
      : research?.status === "blocked"
        ? "blocked"
        : info.stage;
  const selected = members.filter((member) => !excluded.has(member.id));
  const events = new Set(members.map((member) => member.entity_id)).size;
  const artwork = [...new Set(members.flatMap(flaggedArtwork))];
  const canSave =
    !!data &&
    !query.isError &&
    !busy &&
    !query.isFetching &&
    selected.length > 0;
  const actionItem =
    liveItem ??
    (data
      ? {
          ...item,
          meta: {
            ...item.meta,
            review_case: { ...info, fingerprint: data.fingerprint },
          },
        }
      : item);
  const title =
    info.family === "artwork"
      ? "Review shared artwork"
      : info.family === "venue"
        ? "Match the event venue"
        : info.family === "city_identity"
          ? "Establish this place’s identity"
          : info.family === "business_link"
            ? "Research the business relationship"
            : "Review the reported issue";
  return (
    <section
      className="flex min-h-full flex-col bg-card md:h-full md:min-h-0"
      aria-label={title}
    >
      {!["venue", "city_identity", "business_link"].includes(info.family) && (
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-1 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-sm font-semibold">Evidence</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            aria-label="Refresh case evidence"
          >
            <RefreshCw size={16} />
          </Button>
        </header>
      )}
      <div className="flex-1 px-4 py-6 text-sm md:min-h-0 md:overflow-y-auto md:px-6">
        {query.isLoading ? (
          <p role="status">Loading current evidence and affected records…</p>
        ) : query.isError && !data ? (
          <div role="alert">
            <p>{query.error.message}</p>
            <Button className="mt-2" onClick={() => void query.refetch()}>
              Retry loading evidence
            </Button>
          </div>
        ) : !data ? (
          <p>This case is no longer pending. Refresh the queue to continue.</p>
        ) : (
          <div className="space-y-6">
            {query.isError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-4 rounded-element border border-border p-2"
              >
                <p>
                  Could not refresh evidence. Showing the last loaded version.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Retry case evidence"
                  onClick={() => void query.refetch()}
                >
                  Retry
                </Button>
              </div>
            )}
            {info.family === "artwork" && (
              <div>
                {info.family === "artwork" && (
                  <p className="text-sm font-medium">{`${members.length} findings across ${events} events`}</p>
                )}
                <p className="max-w-prose text-xs leading-relaxed text-muted-foreground">
                  {info.family === "artwork"
                    ? "Shared artwork can be valid for a series or organizer. Compare the actual image, event dates and source pages. Exclude any event that needs a different decision."
                    : null}
                </p>
              </div>
            )}
            {info.family === "city_identity" && (
              <>
                {data.city_context && (
                  <CityIdentityReview
                    item={actionItem}
                    city={data.city_context}
                    fingerprint={data.fingerprint}
                    busy={decisionPending || query.isFetching}
                    onEditingChange={onEditingChange}
                    onSaved={(closed) => {
                      if (closed) onSkip();
                      else void query.refetch();
                    }}
                  />
                )}
                <details>
                  <summary className="cursor-pointer text-sm font-medium">
                    Identity evidence and location
                  </summary>
                  <div className="mt-4">
                    <CityIdentityContext
                      value={data.city_context}
                      research={outcome}
                    />
                  </div>
                </details>
              </>
            )}
            {members
              .filter((member) => member.queue_type === "entity-links")
              .map((member) => (
                <NewsEntityLinkContext key={member.id} member={member} />
              ))}
            {info.family === "business_link" && data.business_context && (
              <BusinessMergeContext
                value={data.business_context}
                caseId={info.id}
                fingerprint={data.fingerprint}
                busy={decisionPending || query.isFetching || query.isError}
                onSaved={onSkip}
                onEditingChange={onEditingChange}
                onOpenOrganization={(id) => openEditor("organizations", id)}
                onOpenVenue={(id) => openEditor("venues", id)}
              />
            )}
            {!["artwork", "city_identity", "venue"].includes(info.family) && (
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  Research status
                </summary>
                <section
                  aria-label="Research status"
                  className="rounded-element bg-muted/40 p-2"
                >
                  <h3 className="text-sm font-semibold">
                    {stage === "ready"
                      ? "Evidence available for review"
                      : stage === "blocked"
                        ? "Research is blocked"
                        : data.research_enabled === false
                          ? "Automatic research is paused"
                          : "Automatic research is queued or running"}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed">
                    {(info.family === "city_identity"
                      ? cityResearchExplanation(outcome)
                      : null) ??
                      venueReason ??
                      researchReason ??
                      "The worker will collect source evidence and search for corroborated candidates."}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Attempts: {research?.attempts ?? 0} · Last attempt:{" "}
                    {date(research?.last_attempt_at)}
                  </p>
                  {stage === "blocked" && researchReason && (
                    <p className="mt-2 text-sm font-medium">
                      {reviewBlockerAction(researchReason)} Unchanged blockers
                      do not retry automatically after escalation.
                    </p>
                  )}
                  {research?.status === "retry" && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Next retry: {date(research.next_attempt_at)}
                    </p>
                  )}
                  <SourceLink
                    value={outcome.source_url}
                    label="Open research source"
                  />
                  {["blocked", "retry"].includes(research?.status ?? "") && (
                    <div className="mt-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={retry.isPending}
                        onClick={() => retry.mutate(info.id)}
                      >
                        Queue another research attempt
                      </Button>
                    </div>
                  )}
                  {retry.error && (
                    <p role="alert" className="mt-2 text-sm text-destructive">
                      {retry.error.message}
                    </p>
                  )}
                </section>
              </details>
            )}
            {!!artwork.length && (
              <section aria-label="Artwork under review">
                <h3 className="mb-4 text-base font-semibold">
                  Artwork under review
                </h3>
                <div className="flex flex-wrap gap-2">
                  {artwork.map((url) => (
                    <ReviewImage
                      key={url}
                      src={url}
                      label="Shared event artwork"
                    />
                  ))}
                </div>
              </section>
            )}
            {!["city_identity", "venue", "business_link"].includes(
              info.family,
            ) && (
              <section aria-label="Affected source records">
                <h3 className="mb-4 text-base font-semibold">
                  {info.family === "artwork"
                    ? "Select findings covered by this decision"
                    : "Related findings and current records"}
                </h3>
                <div className="divide-y divide-border border-y border-border">
                  {members.map((member) => {
                    const current = member.current_record ?? {};
                    const dateMismatch =
                      member.meta.review_type === "date_mismatch";
                    const dateEvidence = asObject(member.meta.details);
                    const savedStart = dateMismatch
                      ? timestamp(current.start_date)
                      : null;
                    const startAtDetection = dateMismatch
                      ? timestamp(dateEvidence.start_date)
                      : null;
                    const extractedDate =
                      typeof dateEvidence.extracted_date === "string" &&
                      /^\d{4}-\d{2}-\d{2}$/.test(dateEvidence.extracted_date)
                        ? dateEvidence.extracted_date
                        : null;
                    const flagged =
                      info.family === "artwork" ? flaggedArtwork(member) : [];
                    const liveImages =
                      info.family === "artwork" && Array.isArray(current.images)
                        ? [
                            ...new Set(
                              current.images
                                .map(reviewHttpUrl)
                                .filter((url): url is string => !!url),
                            ),
                          ]
                        : [];
                    const differentImages = liveImages.filter(
                      (url) => !flagged.includes(url),
                    );
                    return (
                      <div key={member.id} className="flex gap-2 py-2">
                        {info.family === "artwork" && (
                          <Checkbox
                            className="mt-1 size-6 shrink-0"
                            checked={!excluded.has(member.id)}
                            aria-label={`Include ${member.title}: ${member.subtitle}`}
                            onCheckedChange={(checked) =>
                              setExcluded((old) => {
                                const next = new Set(old);
                                if (checked) next.delete(member.id);
                                else next.add(member.id);
                                return next;
                              })
                            }
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold">
                            {member.title}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {member.subtitle} ·{" "}
                            {member.source_label ?? member.queue_type}
                          </p>
                          {dateMismatch ? (
                            <section
                              aria-label="Event date comparison"
                              className="mt-2 space-y-2"
                            >
                              <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                                <div>
                                  <dt className="text-muted-foreground">
                                    Saved start (UTC)
                                  </dt>
                                  <dd className="mt-1 font-medium tabular-nums">
                                    {savedStart ? (
                                      <time dateTime={savedStart.toISOString()}>
                                        {savedStart
                                          .toISOString()
                                          .slice(0, 16)
                                          .replace("T", " ")}
                                      </time>
                                    ) : (
                                      "Unavailable"
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-muted-foreground">
                                    Extracted date
                                  </dt>
                                  <dd className="mt-1 font-medium tabular-nums">
                                    {extractedDate ? (
                                      <time dateTime={extractedDate}>
                                        {extractedDate}
                                      </time>
                                    ) : (
                                      "Unavailable"
                                    )}
                                  </dd>
                                </div>
                              </dl>
                              {savedStart &&
                                startAtDetection &&
                                savedStart.getTime() !==
                                  startAtDetection.getTime() && (
                                  <p className="text-sm text-muted-foreground">
                                    The saved start changed after this finding
                                    was created.
                                  </p>
                                )}
                              <p className="text-sm text-muted-foreground">
                                Check that the source identifies this
                                occurrence, including the year.
                              </p>
                              <SourceLink
                                value={dateEvidence.page}
                                label="Open page used for extraction"
                              />
                            </section>
                          ) : (
                            Boolean(current.start_date) && (
                              <p className="mt-2 text-sm">
                                {date(current.start_date)}
                              </p>
                            )
                          )}
                          {Boolean(current.venue_name || current.city) && (
                            <p className="mt-1 text-sm">
                              {[current.venue_name, current.city]
                                .filter(Boolean)
                                .map(String)
                                .join(" · ")}
                            </p>
                          )}
                          {Boolean(current.address) && (
                            <p className="mt-1 text-sm text-muted-foreground">
                              {String(current.address)}
                            </p>
                          )}
                          {Boolean(current.organizer_name) && (
                            <p className="mt-1 text-sm">
                              Organizer: {String(current.organizer_name)}
                            </p>
                          )}
                          {info.family === "artwork" && (
                            <div className="mt-2">
                              {flagged.length > 0 &&
                                liveImages.some((url) =>
                                  flagged.includes(url),
                                ) && (
                                  <p className="text-sm">
                                    The flagged image URL appears on the current
                                    event.
                                  </p>
                                )}
                              {differentImages.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {differentImages.map((url) => (
                                    <ReviewImage
                                      key={url}
                                      src={url}
                                      label={`Current artwork for ${member.title}`}
                                    />
                                  ))}
                                </div>
                              )}
                              {liveImages.length === 0 && (
                                <p className="text-sm text-muted-foreground">
                                  {member.current_record
                                    ? "The current record has no viewable artwork."
                                    : "The current event record is unavailable."}
                                </p>
                              )}
                            </div>
                          )}
                          <div className="mt-1 flex flex-wrap gap-x-4">
                            <SourceLink
                              value={current.website}
                              label="Event source"
                            />
                            <SourceLink
                              value={current.ticket_url}
                              label="Ticket source"
                            />
                          </div>
                          <HistoricalAidsChEvidence item={member} />
                          {member.queue_type === "event-quality" &&
                            member.meta.issue_code ===
                              "CATEGORY_UNRESOLVED" && (
                              <EventCategoryContext member={member} />
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            {info.family === "venue" && data && (
              <VenueMatchPanel
                item={{
                  ...item,
                  entity_table: "events",
                  entity_id: members[0]?.entity_id ?? item.entity_id,
                }}
                busy={busy || query.isFetching || query.isError}
                linkingBlocked={
                  decisionPending ||
                  query.isFetching ||
                  query.isError ||
                  members.length === 0
                }
                decisionPending={decisionPending}
                onEditingChange={onEditingChange}
                onOutcome={(outcome) =>
                  onDecision({ item, action: "reject", payload: { outcome } })
                }
                onReload={() => void query.refetch()}
                onConfirm={(selection) => {
                  if (
                    decisionPending ||
                    query.isFetching ||
                    query.isError ||
                    members.length === 0
                  )
                    return;
                  onDecision({
                    item: actionItem,
                    action: "approve",
                    notes,
                    confirm: true,
                    payload: {
                      ...selection,
                      member_ids: members.map((member) => member.id),
                    },
                  });
                }}
                selection={
                  venueSelection?.fingerprint === data.fingerprint
                    ? venueSelection
                    : null
                }
                onSelect={(selection) =>
                  setVenueSelection(
                    selection
                      ? { ...selection, fingerprint: data.fingerprint }
                      : null,
                  )
                }
              />
            )}
            {info.family === "venue" &&
              stage !== "ready" &&
              !venueSelection && (
                <p role="status" className="text-sm text-muted-foreground">
                  {venueReason ??
                    "Choose a venue or landmark, add a missing place, or use an outdoor meeting point."}
                </p>
              )}
            {info.family !== "venue" && Boolean(outcome.source_evidence) && (
              <section aria-label="Publisher evidence">
                <h3 className="mb-4 text-base font-semibold">
                  Publisher evidence
                </h3>
                <StructuredValue value={outcome.source_evidence} />
              </section>
            )}
            <details
              onToggle={(event) => setAutomationOpen(event.currentTarget.open)}
            >
              <summary className="cursor-pointer text-sm text-muted-foreground">
                Automation details
              </summary>
              {automationOpen && <JevReviewStatus caseId={info.id} />}
            </details>
            <details>
              <summary className="cursor-pointer text-sm text-muted-foreground">
                Technical details
              </summary>
              <div className="mt-2">
                <StructuredValue value={data} />
              </div>
            </details>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      {/* Same order as ActionBar: Skip first, the primary action last on the
        thumb side, full width on a phone. */}
      <footer className="sticky bottom-0 z-10 md:static shrink-0 space-y-2 border-t border-border bg-muted px-4 py-2 md:px-6">
        {data &&
          !["city_identity", "venue", "business_link"].includes(
            info.family,
          ) && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {stage !== "ready"
                ? "Repair the record using Edit, then refresh the evidence. This case cannot be approved yet."
                : info.family === "artwork"
                  ? `Retains the images and closes ${selected.length} selected findings as accepted shared artwork.`
                  : "Review the evidence and repair the record using Edit."}
            </p>
          )}
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            onClick={onSkip}
            disabled={busy}
            className="min-h-10 shrink-0"
          >
            <SkipForward size={16} className="mr-2" />
            Skip
          </Button>
          {data &&
            stage !== "ready" &&
            info.family !== "city_identity" &&
            info.family !== "venue" &&
            info.family !== "business_link" &&
            item.entity_id &&
            item.entity_table && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => openEditor(item.entity_table!, item.entity_id!)}
              >
                Repair record
              </Button>
            )}
          {data && stage === "ready" && info.family === "artwork" && (
            <Button
              className="min-h-10 min-w-0 flex-1 sm:flex-none"
              data-review-action="reject"
              disabled={!canSave}
              onClick={() =>
                onDecision({
                  item: actionItem,
                  action: "reject",
                  notes,
                  confirm: true,
                  payload: { member_ids: selected.map((member) => member.id) },
                })
              }
            >
              Accept shared artwork ({selected.length})
            </Button>
          )}
          {data &&
            stage === "ready" &&
            info.family === "city_identity" &&
            !data.city_context && (
              <Button
                className="min-h-10 min-w-0 flex-1 sm:flex-none"
                data-review-action="approve"
                disabled={!canSave}
                onClick={() =>
                  onDecision({
                    item: actionItem,
                    action: "approve",
                    notes,
                    confirm: true,
                  })
                }
              >
                Recheck corrected record
              </Button>
            )}
        </div>
      </footer>
    </section>
  );
}
