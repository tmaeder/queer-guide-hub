import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewItem } from "@/hooks/useAdminReview";
import type {
  BusinessMergeEvidence,
  ReviewCaseDetails,
} from "@/hooks/useReviewCase";

const state = vi.hoisted(() => ({
  data: null as ReviewCaseDetails | null,
  isFetching: false,
  error: null as Error | null,
  venueQuery: {} as Record<string, unknown>,
  articleRecord: null as Record<string, unknown> | null,
  saveBusiness: vi.fn(),
  openEditor: vi.fn(),
}));
vi.mock("../CityIdentityReview", () => ({
  CityIdentityReview: () => <div>Inline place decision</div>,
}));
vi.mock("../JevReviewStatus", () => ({
  JevReviewStatus: () => <span>Automation status loaded</span>,
}));
vi.mock("@/hooks/useReviewCase", () => ({
  reviewCaseInfo: (item: ReviewItem) => item.meta.review_case,
  useReviewCase: () => ({
    ...state,
    isError: !!state.error,
    isLoading: false,
    refetch: vi.fn(),
  }),
  useRetryReviewResearch: () => ({
    mutate: vi.fn(),
    isPending: false,
    error: null,
  }),
  useBusinessIdentityDecision: () => ({
    mutateAsync: state.saveBusiness,
    isPending: false,
    error: null,
  }),
}));
vi.mock("@/hooks/useVenueMatchReview", () => ({
  useVenueMatchReview: () => state.venueQuery,
}));
vi.mock("@/hooks/useReviewContext", () => ({
  useReviewContext: () => ({
    data: { record: state.articleRecord },
    isFetching: false,
  }),
}));
vi.mock("@/hooks/useDebounce", () => ({
  useDebounce: (value: string) => value,
}));
vi.mock("@/components/admin/shell/AdminShell", () => ({
  useAdminShell: () => ({ openEditor: state.openEditor }),
}));
import { ReviewCaseDetail } from "../ReviewCaseDetail";
import { ReviewDecisionHeader } from "../ReviewDecisionHeader";

const unpairedBusiness = (withVenue = true): BusinessMergeEvidence => ({
  organization: {
    id: "business",
    updated_at: "2026-12-01T12:00:00Z",
    roles: ["venue"],
    name: "Community business",
    city: "Berlin",
    website: "https://source.test/business",
  },
  previous_venue: withVenue ? { name: "Previous venue" } : null,
  surviving_venue: withVenue
    ? {
        id: "venue",
        updated_at: "2026-12-01T12:00:00Z",
        name: "Catalogue venue",
        city: "Berlin",
      }
    : null,
  surviving_organization: null,
  venue_merge_at: withVenue ? "2026-12-01T12:00:00Z" : null,
  pending_fields: [],
});

function renderBusinessReview(onSkip = vi.fn(), flagged = false) {
  const reviewItem = {
    ...item("business_link", "blocked"),
    entity_table: "organizations",
    entity_id: "business",
    title: "Community business",
  };
  state.data!.family = "business_link";
  if (flagged) reviewItem.risk = "safety";
  state.data!.members = [
    {
      ...member("business-finding"),
      queue_type: "business-quality",
      entity_table: "organizations",
      entity_id: "business",
      meta: { finding_id: 101, evidence: { disposition: "linked" } },
    },
  ];
  return render(
    <>
      <ReviewDecisionHeader item={reviewItem} />
      <ReviewCaseDetail
        item={reviewItem}
        busy={false}
        decisionPending={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={onSkip}
      />
    </>,
  );
}

const member = (
  id: string,
): ReviewItem & { current_record: Record<string, unknown> } =>
  ({
    id,
    queue_type: "event-quality",
    title: `Event ${id}`,
    subtitle: "IMAGE_REUSED",
    entity_id: id,
    entity_table: "events",
    meta: {
      evidence: { images: [{ url: "https://example.test/artwork.jpg" }] },
    },
    current_record: {
      start_date: "2026-11-01T20:00:00Z",
      website: "https://example.test/event",
    },
  }) as unknown as ReviewItem & { current_record: Record<string, unknown> };
const item = (family = "artwork", stage = "ready"): ReviewItem =>
  ({
    id: "case",
    queue_type: "review-case",
    title: "Shared artwork",
    entity_id: "e1",
    entity_table: "events",
    meta: {
      review_case: {
        id: "case",
        fingerprint: "old",
        family,
        stage,
        member_count: 2,
      },
    },
  }) as unknown as ReviewItem;
describe("review cases", () => {
  beforeEach(() => {
    state.saveBusiness.mockReset().mockResolvedValue({ ok: true });
    state.openEditor.mockReset();
    state.articleRecord = null;
    state.venueQuery = {
      data: {
        event: {
          id: "e1",
          city_id: "city",
          country_id: "country",
          venue_name: "Source venue",
          updated_at: "2026-10-21T12:00:00Z",
          source_url: "https://source.test/event",
        },
        city: "Zürich",
        country: "Switzerland",
        candidates: [
          {
            id: "venue-live",
            name: "Live catalogue venue",
            address: "42 Source Street",
            website: "https://venue.test",
            name_exact: true,
            distance_m: 40,
          },
        ],
      },
      refetch: vi.fn(),
    };
    state.isFetching = false;
    state.error = null;
    state.data = {
      id: "case",
      family: "artwork",
      fingerprint: "current",
      members: [member("one"), member("two")],
      research: null,
    };
  });
  it("loads automation status only when expanded", () => {
    render(
      <ReviewCaseDetail
        item={item()}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(
      screen.queryByText("Automation status loaded"),
    ).not.toBeInTheDocument();
    const details = screen.getByText("Automation details").closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(screen.getByText("Automation status loaded")).toBeInTheDocument();
  });
  it("keeps cached evidence visible after refresh failure and blocks saving", () => {
    state.error = new Error("Refresh failed");
    render(
      <ReviewCaseDetail
        item={item()}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not refresh evidence",
    );
    expect(
      screen.getByRole("button", { name: "Retry case evidence" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Accept shared artwork (2)" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("checkbox", { name: "Include Event one: IMAGE_REUSED" }),
    ).toBeVisible();
  });
  it("shows the article and model hints on a pending entity-link case", () => {
    state.articleRecord = {
      title: "Local elections in Delaware",
      url: "https://publisher.test/delaware-election",
      content: "Delaware voters went to the polls on Tuesday.",
      quality_decision: { linkedCities: ["Delaware"] },
    };
    state.data!.family = "record";
    state.data!.members = [
      {
        ...member("one"),
        queue_type: "entity-links",
        entity_table: "news_articles",
        content_type: "city",
        title: "Delaware Water Gap",
        meta: { candidate_id: null, context_snippet: "low_confidence" },
      },
    ];
    render(
      <ReviewCaseDetail
        item={item("record", "blocked")}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    const evidence = within(
      screen.getByRole("region", { name: "Article and entity proposal" }),
    );
    expect(evidence.getByText("Delaware Water Gap")).toBeInTheDocument();
    expect(evidence.getByText("Delaware", { exact: true })).toBeInTheDocument();
    expect(
      evidence.getByText("Delaware voters went to the polls on Tuesday."),
    ).toBeInTheDocument();
    expect(
      evidence.getByRole("link", { name: "Open original article" }),
    ).toHaveAttribute("href", "https://publisher.test/delaware-election");
  });
  it("shows the current category and description beside the detector suggestion", () => {
    state.articleRecord = {
      event_type: "other",
      description: "A happy hour with drink specials at the sports bar.",
    };
    state.data!.family = "record";
    state.data!.members = [
      {
        ...member("one"),
        subtitle: "CATEGORY_UNRESOLVED",
        meta: {
          issue_code: "CATEGORY_UNRESOLVED",
          evidence: { inference: { event_type: "sports", confidence: 0.85 } },
        },
      },
    ];
    render(
      <ReviewCaseDetail
        item={item("record", "blocked")}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    const evidence = within(
      screen.getByRole("region", { name: "Event category evidence" }),
    );
    expect(evidence.getByText("other")).toBeInTheDocument();
    expect(
      evidence.getByText("sports · 85% confidence at detection"),
    ).toBeInTheDocument();
    expect(
      evidence.getByText("A happy hour with drink specials at the sports bar."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Event source" })).toHaveAttribute(
      "href",
      "https://example.test/event",
    );
  });
  it("decides routine artwork in one click, preserves exclusions and submits current evidence version", () => {
    const save = vi.fn();
    render(
      <ReviewCaseDetail
        item={item()}
        busy={false}
        onDecision={save}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    const button = screen.getByRole("button", {
      name: "Accept shared artwork (2)",
    });
    expect(button).toBeEnabled();
    expect(
      screen.queryByRole("textbox", { name: /note/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Include Event two/ }),
    );
    expect(
      screen.queryByRole("checkbox", { name: /I checked/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Accept shared artwork (1)" }),
    );
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "reject",
        confirm: true,
        payload: { member_ids: ["one"] },
        item: expect.objectContaining({
          meta: expect.objectContaining({
            review_case: expect.objectContaining({ fingerprint: "current" }),
          }),
        }),
      }),
    );
  });
  it("confirms safety decisions on click using the current evidence fingerprint", () => {
    const save = vi.fn();
    const props = {
      item: { ...item(), risk: "safety" as const },
      busy: false,
      onDecision: save,
      onBack: vi.fn(),
      onSkip: vi.fn(),
    };
    const { rerender } = render(<ReviewCaseDetail {...props} />);
    expect(
      screen.queryByRole("checkbox", { name: /I checked all/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Accept shared artwork (2)" }),
    ).toBeEnabled();
    state.data = { ...state.data!, fingerprint: "new-evidence" };
    rerender(<ReviewCaseDetail {...props} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Accept shared artwork (2)" }),
    );
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        confirm: true,
        item: expect.objectContaining({
          meta: expect.objectContaining({
            review_case: expect.objectContaining({
              fingerprint: "new-evidence",
            }),
          }),
        }),
      }),
    );
  });
  it("shows blocked research and its reason without offering a decision", () => {
    state.data!.family = "venue";
    state.data!.research = {
      status: "blocked",
      attempts: 3,
      last_attempt_at: "2026-10-21T10:00:00Z",
      next_attempt_at: null,
      outcome: {
        reason: "No canonical venue candidates in the same city and country",
        source_url: "javascript:alert(1)",
      },
    };
    render(
      <ReviewCaseDetail
        item={item("venue", "blocked")}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        "No canonical venue candidates in the same city and country",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Link selected venue" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Open research source" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Correct event location" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Link Live catalogue venue" }),
    ).toBeEnabled();
  });
  it("compares the live saved start with the extracted date and links the extraction page", () => {
    state.data!.family = "record";
    state.data!.members = [
      {
        ...member("one"),
        queue_type: "general-review",
        subtitle: "date mismatch",
        meta: {
          review_type: "date_mismatch",
          details: {
            start_date: "2026-10-30T20:00:00Z",
            extracted_date: "2026-11-08",
            page: "https://example.test/programme",
          },
        },
      },
    ];
    render(
      <ReviewCaseDetail
        item={item("record", "blocked")}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    const comparison = within(
      screen.getByRole("region", { name: "Event date comparison" }),
    );
    expect(comparison.getByText("Saved start (UTC)")).toBeInTheDocument();
    expect(comparison.getByText("2026-11-01 20:00")).toHaveAttribute(
      "datetime",
      "2026-11-01T20:00:00.000Z",
    );
    expect(comparison.getByText("2026-11-08")).toHaveAttribute(
      "datetime",
      "2026-11-08",
    );
    expect(comparison.getByText(/saved start changed/)).toBeInTheDocument();
    expect(
      comparison.getByRole("link", { name: "Open page used for extraction" }),
    ).toHaveAttribute("href", "https://example.test/programme");
  });
  it("shows live artwork and accepts decisions when the server routes blocked research to a person", () => {
    const detail = state.data!;
    detail.item = item("artwork", "ready");
    detail.research = {
      status: "blocked",
      attempts: 2,
      last_attempt_at: null,
      next_attempt_at: null,
      outcome: { reason: "visual_evidence_requires_human_review" },
    };
    detail.members[0].current_record!.images = [
      "https://example.test/artwork.jpg",
    ];
    detail.members[1].current_record!.images = [
      "https://example.test/current.jpg",
      "javascript:alert(1)",
    ];
    render(
      <ReviewCaseDetail
        item={item("artwork", "research")}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Accept shared artwork (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The flagged image URL appears on the current event."),
    ).toBeVisible();
    expect(
      screen.getByRole("img", { name: "Current artwork for Event two" }),
    ).toHaveAttribute("src", "https://example.test/current.jpg");
    expect(
      screen.queryByRole("img", { name: "Current artwork for Event one" }),
    ).not.toBeInTheDocument();
  });
  it("shows the venue merge trail and the fields still needing business evidence", () => {
    state.data!.family = "business_link";
    state.data!.business_context = {
      organization: {
        name: "Earlier business profile",
        city: "Berlin",
        address: "42 Source Street",
        phone: "+49 30 5550100",
      },
      previous_venue: { name: "Earlier venue record" },
      surviving_venue: {
        name: "Surviving venue record",
        address: "42 Source Street",
        city: "Potsdam",
        phone: "+49 331 5550100",
        website: "https://venue.test/",
      },
      surviving_organization: {
        id: "surviving-organization",
        name: "Current business profile",
        website: "javascript:alert(1)",
      },
      venue_merge_at: "2026-10-21T12:00:00Z",
      pending_fields: ["description", "phone"],
    };
    render(
      <ReviewCaseDetail
        item={item("business_link", "research")}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    const evidence = within(
      screen.getByRole("region", { name: "Business and venue records" }),
    );
    expect(evidence.getByText("Surviving venue record")).not.toBeVisible();
    fireEvent.click(screen.getByText("Venue merge evidence"));
    expect(evidence.getByText("Earlier business profile")).toBeInTheDocument();
    expect(evidence.getByText("Current business profile")).toBeInTheDocument();
    expect(evidence.getByText("Earlier venue record")).toBeInTheDocument();
    expect(evidence.getByText("Surviving venue record")).toBeInTheDocument();
    expect(evidence.getByText("Description, Phone")).toBeInTheDocument();
    expect(evidence.getByText("Berlin")).toBeVisible();
    expect(evidence.getByText(/Potsdam/)).toBeVisible();
    expect(evidence.getByText(/\+49 30 5550100/)).toBeVisible();
    expect(evidence.getByText(/\+49 331 5550100/)).toBeVisible();
    fireEvent.click(screen.getByText("Edit business details"));
    expect(
      evidence.getByRole("button", {
        name: "Review surviving business details",
      }),
    ).toBeEnabled();
    expect(
      evidence.getByRole("link", { name: "Venue website" }),
    ).toHaveAttribute("href", "https://venue.test/");
    expect(
      evidence.queryByRole("link", { name: "Organization website" }),
    ).not.toBeInTheDocument();
  });
  it("records separate businesses inline with a source and no note", async () => {
    state.data!.family = "business_link";
    state.data!.business_context = {
      organization: {
        id: "source",
        name: "Earlier profile",
        updated_at: "source-stamp",
        website: "https://source.test/business",
      },
      surviving_organization: {
        id: "target",
        name: "Surviving profile",
        updated_at: "target-stamp",
      },
      previous_venue: null,
      surviving_venue: null,
      venue_merge_at: "2026-12-01",
      pending_fields: [],
      field_transfer: {},
    };
    const saved = vi.fn();
    render(
      <ReviewCaseDetail
        item={item("business_link", "research")}
        busy={false}
        onDecision={vi.fn()}
        onSkip={saved}
        onBack={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Keep businesses separate" }),
    );
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(state.saveBusiness).toHaveBeenCalledWith(
      expect.objectContaining({
        caseId: "case",
        fingerprint: "current",
        updatedAt: "source-stamp",
        targetId: "target",
        targetUpdatedAt: "target-stamp",
        outcome: "separate",
        notes: "",
        sourceUrl: "https://source.test/business",
      }),
    );
  });
  it("shows transferred details and blocks invalid sources or stale business merges", () => {
    state.data!.family = "business_link";
    state.data!.business_context = {
      organization: {
        id: "source",
        name: "Earlier profile",
        updated_at: "source-stamp",
        website: "https://source.test/business",
      },
      surviving_organization: {
        id: "target",
        name: "Surviving profile",
        updated_at: "target-stamp",
      },
      previous_venue: null,
      surviving_venue: null,
      venue_merge_at: "2026-12-01",
      pending_fields: ["description"],
      field_transfer: {
        description: "Description carried from earlier profile",
      },
    };
    const props = {
      item: item("business_link", "research"),
      busy: false,
      onDecision: vi.fn(),
      onSkip: vi.fn(),
      onBack: vi.fn(),
    };
    const { rerender } = render(<ReviewCaseDetail {...props} />);
    fireEvent.click(screen.getByText("Missing details carried over by merge"));
    const save = screen.getByRole("button", {
      name: "Merge business profiles",
    });
    expect(
      within(
        screen.getByRole("region", { name: "Details transferred by merge" }),
      ).getByText("Description carried from earlier profile"),
    ).toBeVisible();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(save).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Source supporting this decision"), {
      target: { value: "javascript:alert(1)" },
    });
    expect(save).toBeDisabled();
    expect(
      screen.getByText("Enter a valid source link or clear it before saving."),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("Source supporting this decision"), {
      target: { value: "https://new-source.test/" },
    });
    expect(save).toBeEnabled();
    state.data!.business_context = {
      ...state.data!.business_context,
      surviving_organization: {
        ...state.data!.business_context.surviving_organization!,
        updated_at: "new-stamp",
      },
    };
    rerender(<ReviewCaseDetail {...props} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Business or venue evidence changed",
    );
    expect(save).toBeDisabled();
    expect(state.saveBusiness).not.toHaveBeenCalled();
  });
  it("uses live comparison and clears venue selection when case evidence changes", () => {
    state.data!.family = "venue";
    state.data!.members = [member("source-one"), member("source-two")].map(
      (m) => ({
        ...m,
        entity_id: "e1",
        current_record: {
          ...m.current_record,
          updated_at: "stale-cached-timestamp",
        },
      }),
    );
    const save = vi.fn();
    const props = {
      item: item("venue"),
      busy: false,
      onDecision: save,
      onBack: vi.fn(),
      onSkip: vi.fn(),
    };
    const { rerender } = render(<ReviewCaseDetail {...props} />);
    expect(screen.getByText("42 Source Street")).toBeVisible();
    expect(screen.getByText(/Exact name/)).toHaveTextContent("40 m");
    expect(screen.queryByLabelText("Search venues in this city")).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: /note/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: /I checked/ }),
    ).not.toBeInTheDocument();
    const link = screen.getByRole("button", {
      name: "Link Live catalogue venue",
    });
    expect(link).toBeEnabled();
    fireEvent.click(link);
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {
          venue_id: "venue-live",
          member_ids: ["source-one", "source-two"],
          expected_updated_at: "2026-10-21T12:00:00Z",
          event_location: {
            kind: "venue",
            location_id: "venue-live",
            fields: {},
          },
        },
      }),
    );
    state.data = { ...state.data!, fingerprint: "new-current-evidence" };
    rerender(<ReviewCaseDetail {...props} />);
    state.isFetching = true;
    rerender(<ReviewCaseDetail {...props} />);
    expect(
      screen.getByRole("button", { name: "Link Live catalogue venue" }),
    ).toBeDisabled();
  });
  it("allows a human to choose a current catalogue venue while research is incomplete", () => {
    state.data = {
      ...state.data!,
      family: "venue",
      research: {
        status: "blocked",
        attempts: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        outcome: { reason: "missing_action_candidate" },
      },
      candidates: [
        {
          name: "Catalogue hall",
          address: "42 Source Street",
          distance_m: 40,
          website: "https://venue.test",
        },
        {
          venue_name: "Another hall",
          name_exact: false,
          website: "javascript:alert(1)",
        },
      ],
    };
    render(
      <ReviewCaseDetail
        item={item("venue", "research")}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        "Research found no verified catalogue match for this event.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Research venue candidates" }),
    ).toBeNull();
    expect(screen.getByText("Live catalogue venue")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Link Live catalogue venue" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Correct event location" }),
    ).toBeEnabled();
  });

  it("does not offer a decision when current evidence failed to load", () => {
    state.data = null;
    state.error = new Error("Evidence unavailable");
    render(
      <ReviewCaseDetail
        item={item()}
        busy={false}
        onDecision={vi.fn()}
        onBack={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Evidence unavailable");
    expect(
      screen.queryByRole("button", { name: /Accept shared artwork/ }),
    ).not.toBeInTheDocument();
  });
  it("asks about the venue when no second business exists and links it inline", async () => {
    state.data!.business_context = unpairedBusiness();
    const next = vi.fn();
    renderBusinessReview(next);
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Does this business belong to this venue?",
      }),
    ).toBeVisible();
    expect(
      screen.queryByText(/Compare these profiles/),
    ).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole("region", { name: "Business venue link" }),
      ).getByText("Catalogue venue"),
    ).toBeVisible();
    const link = screen.getByRole("button", { name: "Link this venue" });
    expect(link).toBeEnabled();
    fireEvent.click(link);
    await waitFor(() => expect(next).toHaveBeenCalledOnce());
    expect(state.saveBusiness).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "link_venue",
        targetId: "venue",
        targetUpdatedAt: "2026-12-01T12:00:00Z",
        sourceUrl: "https://source.test/business",
        notes: "",
        confirm: true,
      }),
    );
  });
  it("reviews an independent business in one click without a note field", async () => {
    state.data!.business_context = unpairedBusiness(false);
    const next = vi.fn();
    renderBusinessReview(next);
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Does this business need a linked catalogue record?",
      }),
    ).toBeVisible();
    expect(screen.queryByText("Venue merge evidence")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Link this venue" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(state.openEditor).toHaveBeenCalledWith("organizations", "business");
    fireEvent.click(
      screen.getByRole("button", { name: "Keep independent profile" }),
    );
    await waitFor(() => expect(next).toHaveBeenCalledOnce());
    expect(state.saveBusiness).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "independent",
        targetId: null,
        targetUpdatedAt: null,
        notes: "",
        confirm: true,
      }),
    );
  });
  it("accepts valid source edits but blocks stale proposed venue evidence", () => {
    state.data!.business_context = unpairedBusiness();
    const view = renderBusinessReview(vi.fn(), true);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const link = screen.getByRole("button", { name: "Link this venue" });
    expect(link).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Source supporting this decision"), {
      target: { value: "https://new-source.test/business" },
    });
    expect(link).toBeEnabled();
    state.data!.business_context = {
      ...state.data!.business_context,
      surviving_venue: {
        ...state.data!.business_context!.surviving_venue!,
        updated_at: "2026-12-02T12:00:00Z",
      },
    };
    const reviewItem = item("business_link", "blocked");
    reviewItem.risk = "safety";
    view.rerender(
      <>
        <ReviewDecisionHeader item={reviewItem} />
        <ReviewCaseDetail
          item={reviewItem}
          busy={false}
          decisionPending={false}
          onDecision={vi.fn()}
          onBack={vi.fn()}
          onSkip={vi.fn()}
        />
      </>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Business or venue evidence changed",
    );
    expect(
      screen.getByRole("button", { name: "Keep business separate" }),
    ).toBeDisabled();
    expect(state.saveBusiness).not.toHaveBeenCalled();
  });
  it("keeps a profile without requiring a source URL or note", async () => {
    state.data!.business_context = unpairedBusiness(false);
    state.data!.business_context.organization.website = null;
    renderBusinessReview();
    fireEvent.click(
      screen.getByRole("button", { name: "Keep independent profile" }),
    );
    await waitFor(() =>
      expect(state.saveBusiness).toHaveBeenCalledWith(
        expect.objectContaining({
          outcome: "independent",
          sourceUrl: "",
          notes: "",
          confirm: true,
        }),
      ),
    );
  });
  it("confirms protected evidence while preserving the separate outcome", async () => {
    state.data!.business_context = unpairedBusiness();
    state.data!.business_context.organization.safety_gated = true;
    renderBusinessReview();
    const separate = screen.getByRole("button", {
      name: "Keep business separate",
    });
    expect(separate).toBeEnabled();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(separate).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Link this venue" }),
    ).toBeDisabled();
    fireEvent.click(separate);
    await waitFor(() =>
      expect(state.saveBusiness).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: "independent", confirm: true }),
      ),
    );
  });
  it("confirms fresh case risk on decision click without another checkbox", () => {
    state.data!.business_context = unpairedBusiness();
    state.data!.item = { ...item("business_link"), risk: "safety" };
    renderBusinessReview();
    expect(
      screen.getByRole("button", { name: "Link this venue" }),
    ).toBeEnabled();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Link this venue" }),
    ).toBeEnabled();
  });
  it("sends only one independent decision while the first save is pending", async () => {
    state.data!.business_context = unpairedBusiness(false);
    let finish = () => {};
    state.saveBusiness.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true });
        }),
    );
    const next = vi.fn();
    renderBusinessReview(next);
    const save = screen.getByRole("button", {
      name: "Keep independent profile",
    });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(state.saveBusiness).toHaveBeenCalledOnce();
    finish();
    await waitFor(() => expect(next).toHaveBeenCalledOnce());
  });
  it("keeps the two-profile identity question when a second business exists", () => {
    state.data!.business_context = {
      ...unpairedBusiness(),
      surviving_organization: {
        id: "other-business",
        name: "Other business",
        updated_at: "2026-12-01T12:00:00Z",
      },
    };
    renderBusinessReview();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Do these profiles describe the same business?",
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole("region", { name: "Business venue link" }),
    ).not.toBeInTheDocument();
  });
  it("opens proposed venue editing in the queue overlay", () => {
    state.data!.business_context = unpairedBusiness();
    renderBusinessReview();
    fireEvent.click(screen.getByText("Venue details"));
    fireEvent.click(
      screen.getByRole("button", { name: "Edit proposed venue" }),
    );
    expect(state.openEditor).toHaveBeenCalledWith("venues", "venue");
  });
  it("preserves the draft when a second business appears until the admin discards it", () => {
    state.data!.business_context = unpairedBusiness();
    const view = renderBusinessReview();
    fireEvent.change(screen.getByLabelText("Source supporting this decision"), {
      target: { value: "https://draft.test/current-evidence" },
    });
    state.data!.business_context = {
      ...state.data!.business_context,
      surviving_organization: {
        id: "other-business",
        name: "Other business",
        updated_at: "2026-12-02T12:00:00Z",
      },
    };
    const reviewItem = item("business_link", "blocked");
    view.rerender(
      <>
        <ReviewDecisionHeader item={reviewItem} />
        <ReviewCaseDetail
          item={reviewItem}
          busy={false}
          decisionPending={false}
          onDecision={vi.fn()}
          onBack={vi.fn()}
          onSkip={vi.fn()}
        />
      </>,
    );
    expect(
      screen.getByLabelText("Source supporting this decision"),
    ).toHaveValue("https://draft.test/current-evidence");
    expect(
      screen.getByRole("button", { name: "Keep business separate" }),
    ).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("evidence changed");
    fireEvent.click(screen.getByRole("button", { name: "Discard decision" }));
    expect(
      screen.getByRole("region", { name: "Business and venue records" }),
    ).toBeVisible();
    expect(
      screen.queryByDisplayValue("https://draft.test/current-evidence"),
    ).not.toBeInTheDocument();
    expect(state.saveBusiness).not.toHaveBeenCalled();
  });
  it("keeps an unsaved source URL when the second business disappears", () => {
    state.data!.business_context = {
      ...unpairedBusiness(),
      surviving_organization: {
        id: "other-business",
        name: "Other business",
        updated_at: "2026-12-01T12:00:00Z",
      },
    };
    const view = renderBusinessReview();
    fireEvent.change(screen.getByLabelText("Source supporting this decision"), {
      target: { value: "https://draft.test/paired-decision" },
    });
    state.data!.business_context = unpairedBusiness();
    const reviewItem = item("business_link", "blocked");
    view.rerender(
      <>
        <ReviewDecisionHeader item={reviewItem} />
        <ReviewCaseDetail
          item={reviewItem}
          busy={false}
          decisionPending={false}
          onDecision={vi.fn()}
          onBack={vi.fn()}
          onSkip={vi.fn()}
        />
      </>,
    );
    expect(
      screen.getByLabelText("Source supporting this decision"),
    ).toHaveValue("https://draft.test/paired-decision");
    fireEvent.click(screen.getByRole("button", { name: "Discard decision" }));
    expect(
      screen.getByRole("region", { name: "Business venue link" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Keep business separate" }),
    ).toBeEnabled();
    expect(state.saveBusiness).not.toHaveBeenCalled();
  });
});

it("renders only historical branch-specific service context beside a blocked tag case", () => {
  state.data = {
    id: "case",
    family: "tag-pair",
    fingerprint: "current",
    research: null,
    members: [
      {
        ...member("aids-40"),
        id: "suggestion-40",
        entity_id: "aids-40",
        queue_type: "tags",
        entity_table: "organization",
        source: "entity-tag-rules-v1",
        title: "hepatitis-testing",
      },
    ],
  };
  state.articleRecord = {
    id: "aids-40",
    address: "Rue Rainer Maria Rilke 4",
    postal_code: "3960",
    website: "https://www.sipe-vs.ch/",
    field_provenance: {
      source: {
        name: "aids-ch",
        registry: "repertoire-sante-sexuelle.ch",
        external_id: "40",
        url: "https://aids.ch/en/addresses/",
        fetched_at: "2026-08-31T04:25:03Z",
      },
    },
    enrichment_status: { "aids-ch": { offered_tests: ["Hepatitis C"] } },
  };
  const decide = vi.fn();
  render(
    <ReviewCaseDetail
      item={item("tag-pair", "blocked")}
      busy={false}
      onDecision={decide}
      onSkip={vi.fn()}
      onBack={vi.fn()}
    />,
  );
  expect(
    screen.getByRole("region", { name: "Historical registry evidence" }),
  ).toHaveTextContent("Hepatitis C");
  expect(
    screen.getByRole("region", { name: "Historical registry evidence" }),
  ).toHaveTextContent("unverified");
  expect(decide).not.toHaveBeenCalled();
});
