import type { ReviewItem } from "@/hooks/useAdminReview";
import { useReviewContext } from "@/hooks/useReviewContext";
import { reviewEntityTable, reviewHttpUrl } from "./reviewEvidence";

const claims = {
  "interpreter-available": {
    field: "service_channels",
    labels: ["with an interpreter upon request"],
    caution:
      "Interpreter upon request does not mean immediate availability, every language, or sign-language interpretation.",
  },
  "hepatitis-testing": {
    field: "offered_tests",
    labels: ["Hepatitis A/B", "Hepatitis C"],
    caution:
      "Only the listed hepatitis tests are recorded. Vaccination, counselling and other hepatitis tests are not implied.",
  },
  "abortion-care": {
    field: "healthcare_services",
    labels: ["Medical abortion", "Surgical abortion"],
    caution:
      "Only the listed service types are recorded. Counselling or referral is not proof of on-site treatment; check the branch and eligibility with the provider.",
  },
} as const;

type Claim = keyof typeof claims;
const object = (value: unknown): Record<string, unknown> =>
  value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

function isAidsChServiceReview(item: ReviewItem): boolean {
  return (
    item.queue_type === "tags" &&
    item.source === "entity-tag-rules-v1" &&
    reviewEntityTable(item.entity_table) === "organizations" &&
    !!item.entity_id &&
    Object.hasOwn(claims, item.title)
  );
}

/** Historical branch hints only; they are neither a current source citation nor a review decision. */
function historicalAidsChEvidence(
  item: ReviewItem,
  record: Record<string, unknown> | null | undefined,
) {
  if (!isAidsChServiceReview(item) || !record || record.id !== item.entity_id)
    return null;
  const source = object(object(record.field_provenance).source);
  const details = object(object(record.enrichment_status)["aids-ch"]);
  const externalId = text(source.external_id);
  const fetchedAt = text(source.fetched_at);
  const sourceUrl = reviewHttpUrl(source.url);
  const address = text(record.address);
  if (
    source.name !== "aids-ch" ||
    source.registry !== "repertoire-sante-sexuelle.ch" ||
    !/^\d+$/.test(externalId) ||
    !sourceUrl ||
    !["aids.ch", "www.aids.ch"].includes(new URL(sourceUrl).hostname) ||
    !Number.isFinite(Date.parse(fetchedAt)) ||
    !address
  )
    return null;

  const claim = claims[item.title as Claim];
  const raw = details[claim.field];
  if (!Array.isArray(raw)) return null;
  const recorded = claim.labels.filter((label) => raw.includes(label));
  if (!recorded.length) return null;

  return {
    externalId,
    fetchedAt: new Date(fetchedAt).toISOString().slice(0, 10),
    sourceUrl,
    address: [address, text(record.postal_code)].filter(Boolean).join(", "),
    providerUrl: reviewHttpUrl(record.website),
    recorded,
    caution: claim.caution,
  };
}

export function HistoricalAidsChEvidence({ item }: { item: ReviewItem }) {
  const enabled = isAidsChServiceReview(item);
  const context = useReviewContext(item, undefined, enabled);
  const evidence = historicalAidsChEvidence(item, context.data?.record);
  if (!enabled || context.isFetching || context.isError || !evidence)
    return null;

  return (
    <section
      aria-label="Historical registry evidence"
      className="mt-2 space-y-2 bg-muted/40 p-4"
    >
      <h4 className="text-sm font-semibold">
        Historical registry evidence — unverified
      </h4>
      <p className="text-sm">
        Swiss sexual-health directory, branch #{evidence.externalId} ·{" "}
        {evidence.address}
      </p>
      <p className="text-sm">
        Imported on{" "}
        <time dateTime={evidence.fetchedAt}>{evidence.fetchedAt}</time>; not a
        current service confirmation.
      </p>
      <ul className="list-disc pl-4 text-sm">
        {evidence.recorded.map((label) => (
          <li key={label}>{label}</li>
        ))}
      </ul>
      <p className="text-sm">{evidence.caution}</p>
      <p className="text-xs text-muted-foreground">
        For reviewers only. Verify a current official source for this exact
        branch before deciding; no approval or publication is implied.
      </p>
      <div className="flex flex-wrap gap-4">
        <a
          href={evidence.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm"
        >
          Original registry
        </a>
        {evidence.providerUrl && (
          <a
            href={evidence.providerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm"
          >
            Provider website
          </a>
        )}
      </div>
    </section>
  );
}
