import { useEffect, useState } from 'react';
import { SkipForward } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { StructuredValue } from '@/components/admin/triage/StructuredDataView';
import { useReviewContext } from '@/hooks/useReviewContext';
import {
  proposalKey,
  useReviewProposalGroup,
  type ReviewProposalGroup,
} from '@/hooks/useReviewProposalGroup';
import type { ReviewDecision, ReviewItem } from '@/hooks/useAdminReview';
import { decodeHtmlEntities } from '@/lib/decodeHtmlEntities';
import { reviewCitations, type ReviewCitation } from './reviewEvidence';
import { RecordPreview } from './RecordPreview';
import { ReviewTaskDetail } from './ReviewTaskDetail';

type Props = {
  item: ReviewItem;
  busy: boolean;
  error?: string;
  onDecision: (decision: ReviewDecision) => void;
  onSkip: () => void;
  onBack: () => void;
  onEditingChange?: (editing: boolean) => void;
};
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const source = (item: ReviewItem) => object(item.meta.group_source);

function ReferenceLinks({ label, citations }: { label: string; citations: ReviewCitation[] }) {
  const unique = [...new Map(citations.map((entry) => [entry.url, entry])).values()];
  if (!unique.length) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {unique.map(({ url }) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-10 break-all text-sm text-muted-foreground hover:text-foreground"
        >
          {new URL(url).hostname}
        </a>
      ))}
    </nav>
  );
}
const field = (item: ReviewItem) =>
  String(item.meta.field ?? object(source(item).proposed_value).field ?? 'description');
const proposed = (item: ReviewItem): unknown => {
  const value = source(item).proposed_value ?? item.meta.proposed_value;
  return item.queue_type === 'tag-enrichment' || item.queue_type === 'ai-suggestions'
    ? (object(value).value ?? value)
    : value;
};
const label = (value: string) => value.replace(/_/g, ' ').replace(/^./, (s) => s.toUpperCase());
const translationText = (value: unknown) => {
  const text = typeof value === 'string' ? value : '';
  try {
    return decodeHtmlEntities(text);
  } catch {
    return text;
  }
};

export function ProposalGroupDetail(props: Props) {
  const query = useReviewProposalGroup(props.item.id);
  if (!query.data)
    return (
      <div className="space-y-4 p-4">
        <p role={query.isError ? 'alert' : 'status'}>
          {query.isError
            ? query.error.message
            : query.isLoading
              ? 'Loading suggestions…'
              : 'This group is no longer pending.'}
        </p>
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Refresh
        </Button>
        {!query.isLoading && (
          <Button variant="ghost" disabled={props.busy} onClick={props.onSkip}>
            Next review
          </Button>
        )}
      </div>
    );
  return (
    <div className="flex min-h-full flex-col md:h-full md:min-h-0">
      {query.isError && (
        <div className="shrink-0 space-y-2 border-b border-border p-4">
          <p role="alert">Could not refresh suggestions. Retry before deciding.</p>
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Retry suggestions
          </Button>
        </div>
      )}
      <div className="flex-1 md:min-h-0">
        <GroupSelection
          key={props.item.id}
          {...props}
          readFailed={query.isError}
          data={query.data}
          refreshing={query.isFetching}
        />
      </div>
    </div>
  );
}

function GroupSelection({
  item,
  data: latestData,
  busy,
  error,
  onDecision,
  onSkip,
  onBack,
  onEditingChange,
  refreshing,
  readFailed,
}: Props & { data: ReviewProposalGroup; refreshing: boolean; readFailed: boolean }) {
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [draftSource, setDraftSource] = useState<ReviewProposalGroup | null>(null);
  const dirty =
    removed.size > 0 || Object.keys(choices).length > 0 || Object.keys(values).length > 0;
  const data = dirty ? (draftSource ?? latestData) : latestData;
  const stale = dirty && data.fingerprint !== latestData.fingerprint;
  const context = useReviewContext(data.item);
  const beginChange = () => {
    if (!dirty) setDraftSource(latestData);
  };
  const toggleProposal = (key: string) => {
    beginChange();
    setRemoved((old) => {
      const next = new Set(old);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const chooseVersion = (name: string, value: string) => {
    beginChange();
    setChoices((old) => ({ ...old, [name]: value }));
  };
  useEffect(() => {
    onEditingChange?.(dirty);
    return () => onEditingChange?.(false);
  }, [dirty, onEditingChange]);
  const { kind, locale } = data.spec;
  const optionKey = (member: ReviewItem) =>
    kind === 'tags'
      ? `tag:${String(object(member.meta.group_tag).id ?? member.meta.tag_id ?? proposalKey(member))}`
      : `${field(member)}:${JSON.stringify(proposed(member))}`;
  const uniqueOptions = (members: ReviewItem[]) => [
    ...new Map(members.map((m) => [optionKey(m), m])).values(),
  ];
  const disabled = busy || refreshing || readFailed || stale;
  const fields = new Map<string, ReviewItem[]>();
  for (const member of data.members) {
    const key = field(member);
    fields.set(key, [...(fields.get(key) ?? []), member]);
  }
  const conflicts = new Set(
    [...fields]
      .filter(([, members]) => new Set(members.map((m) => JSON.stringify(proposed(m)))).size > 1)
      .map(([key]) => key),
  );
  const selected = data.members.filter(
    (member) =>
      !removed.has(optionKey(member)) &&
      (!conflicts.has(field(member)) ||
        choices[field(member)] === JSON.stringify(proposed(member))),
  );
  const unresolved = [...conflicts].some((key) => choices[key] === undefined);
  const selectedCount = uniqueOptions(selected).length;
  const tagOptions = kind === 'tags' ? uniqueOptions(data.members) : [];
  const singleTag = tagOptions.length === 1;
  const isPlace = (member: ReviewItem) => object(member.meta.group_tag).entity_kind === 'place';
  const onlyPlaces = tagOptions.length > 0 && tagOptions.every(isPlace);
  const placeSelected = kind === 'tags' && selected.some(isPlace);
  const submit = (action: 'approve' | 'reject', payload?: Record<string, unknown>) => {
    if (action === 'approve' && placeSelected) return;
    const members = action === 'reject' ? [] : selected;
    const reviewedValues =
      kind === 'translations'
        ? Object.fromEntries(
            members.map((m) => [
              proposalKey(m),
              values[optionKey(m)] ?? translationText(proposed(m)),
            ]),
          )
        : {};
    onDecision({
      item: data.item,
      action,
      confirm: true,
      payload: {
        proposal_group: {
          fingerprint: data.fingerprint,
          selected: members.map(proposalKey),
          reviewed_values: reviewedValues,
        },
        ...payload,
      },
    });
  };
  if (kind === 'findings')
    return (
      <div className="flex h-full min-h-0 flex-col">
        <p className="border-b px-4 py-2 text-sm text-muted-foreground">
          {data.members.length} identical findings for this content · one decision resolves all.
        </p>
        <ReviewTaskDetail
          item={data.members[0]}
          busy={disabled}
          decisionPending={busy}
          error={error}
          onSkip={onSkip}
          onBack={onBack}
          onEditingChange={onEditingChange}
          onDecision={(decision) =>
            submit(decision.action === 'reject' ? 'reject' : 'approve', decision.payload)
          }
        />
      </div>
    );
  const emptyTranslation =
    kind === 'translations' &&
    selected.some((m) => !(values[optionKey(m)] ?? translationText(proposed(m))).trim());
  return (
    <div className="flex min-h-full flex-col md:h-full md:min-h-0">
      <div className="flex-1 space-y-6 p-4 md:min-h-0 md:overflow-y-auto md:p-6">
        {kind === 'tags' ? (
          <>
            {onlyPlaces ? (
              <p role="status" className="text-sm">
                Places cannot be assigned as tags. Rejecting these suggestions leaves the location
                unchanged.
              </p>
            ) : (
              !singleTag && (
                <p className="text-sm text-muted-foreground">
                  Keep matching tags. Removed suggestions will be rejected when you save.
                </p>
              )
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {kind === 'translations'
              ? `Review these translations together (${locale}). Remove any you do not want to apply.`
              : 'Review these corrections together. Remove any you do not want to apply.'}{' '}
            One decision saves the selection and rejects removed proposals.
          </p>
        )}
        {(context.isError ||
          (!context.isLoading && !context.isFetching && !context.data?.record)) && (
          <div className="space-y-2">
            <p role="alert">
              Content preview is unavailable. Retry before approving, or reject the proposals.
            </p>
            <Button
              variant="outline"
              disabled={context.isFetching || busy}
              onClick={() => void context.refetch()}
            >
              Retry content preview
            </Button>
          </div>
        )}
        {context.data?.record && (
          <div className="space-y-2">
            {String(context.data.record.title ?? context.data.record.name ?? item.title) !==
              item.title && (
              <p className="font-medium">
                Current title: {String(context.data.record.title ?? context.data.record.name)}
              </p>
            )}
            {typeof context.data.record.description === 'string' &&
              (kind === 'tags' || !fields.has('description')) && (
                <p className="line-clamp-4 whitespace-pre-wrap text-sm text-muted-foreground">
                  {context.data.record.description}
                </p>
              )}
            {kind === 'tags' && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Record references are not evidence for an individual tag.
                </p>
                <ReferenceLinks
                  label="Record references"
                  citations={reviewCitations({}, context.data.record)}
                />
              </div>
            )}
            {!!context.data.record.tags && (
              <div className="text-sm">
                <span className="text-muted-foreground">Current tags: </span>
                <StructuredValue value={context.data.record.tags} />
              </div>
            )}
          </div>
        )}
        <div aria-label="Suggestions" className="space-y-4">
          {kind === 'tags'
            ? tagOptions.map((member) => {
                const key = optionKey(member);
                const excluded = removed.has(key);
                const sources = data.members
                  .filter((copy) => optionKey(copy) === key)
                  .map((copy) => reviewCitations(object(source(copy).metadata)));
                const missing = sources.filter((references) => references.length === 0).length;
                const name = String(
                  object(member.meta.group_tag).name ??
                    source(member).suggested_tag_name ??
                    member.title,
                );
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-4 rounded-element border border-border p-4"
                  >
                    <div>
                      <p
                        className={excluded ? 'text-muted-foreground line-through' : 'font-medium'}
                      >
                        {name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Proposal source references (not yet verified).
                      </p>
                      <ReferenceLinks
                        label={`Source references for ${name}`}
                        citations={sources.flat()}
                      />
                      {missing > 0 && (
                        <p className="text-xs text-muted-foreground">
                          No source URL attached to {missing} of {sources.length} proposals.
                        </p>
                      )}
                      {isPlace(member) && !excluded && !onlyPlaces && (
                        <p className="text-sm">
                          Place names cannot be assigned as tags. Remove this suggestion to
                          continue.
                        </p>
                      )}
                      {excluded && (
                        <p className="text-xs text-muted-foreground">Will be rejected</p>
                      )}
                    </div>
                    {!singleTag && !onlyPlaces && (
                      <Button
                        variant="ghost"
                        disabled={disabled}
                        aria-label={`${excluded ? 'Restore' : 'Remove'} ${name}`}
                        onClick={() => toggleProposal(key)}
                      >
                        {excluded ? 'Restore' : 'Remove'}
                      </Button>
                    )}
                  </div>
                );
              })
            : [...fields].map(([name, members]) => (
                <section
                  key={name}
                  aria-label={label(name)}
                  className="space-y-4 rounded-element border border-border p-4"
                >
                  <h3 className="font-semibold">{label(name)}</h3>
                  <div className="text-sm">
                    <p className="text-xs text-muted-foreground">
                      {kind === 'translations' ? 'Original' : 'Current'}
                    </p>
                    <StructuredValue
                      value={context.data?.record?.[name] ?? members[0].meta.current_value ?? null}
                    />
                    {kind === 'translations' &&
                      !!object(context.data?.record?.[`${name}_i18n`])[locale ?? ''] && (
                        <div className="mt-2">
                          <p className="text-xs text-muted-foreground">
                            Current translation ({locale})
                          </p>
                          <StructuredValue
                            value={object(context.data?.record?.[`${name}_i18n`])[locale ?? '']}
                          />
                        </div>
                      )}
                  </div>
                  {conflicts.has(name) && (
                    <p className="text-sm font-medium">Choose one version:</p>
                  )}
                  {uniqueOptions(members).map((member) => {
                    const key = optionKey(member);
                    const excluded = removed.has(key);
                    const version = JSON.stringify(proposed(member));
                    return (
                      <div key={key} className="space-y-2 border-t border-border pt-4">
                        {kind === 'translations' ? (
                          <Textarea
                            aria-label={`Proposed ${label(name)} (${locale})`}
                            disabled={busy || refreshing || excluded}
                            readOnly={readFailed || stale}
                            value={values[key] ?? translationText(proposed(member))}
                            onChange={(e) => {
                              beginChange();
                              setValues((old) => ({ ...old, [key]: e.target.value }));
                            }}
                          />
                        ) : (
                          <div
                            className={excluded ? 'text-muted-foreground line-through' : 'text-sm'}
                          >
                            <StructuredValue value={proposed(member)} field={name} />
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {conflicts.has(name) && (
                            <Button
                              variant={choices[name] === version ? 'default' : 'outline'}
                              disabled={disabled || excluded}
                              aria-pressed={choices[name] === version}
                              onClick={() => chooseVersion(name, version)}
                            >
                              Use this version
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            disabled={disabled}
                            aria-label={`${excluded ? 'Restore' : 'Remove'} ${label(name)} proposal ${members.indexOf(member) + 1}`}
                            onClick={() => toggleProposal(key)}
                          >
                            {excluded ? 'Restore' : 'Remove'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                  {conflicts.has(name) && (
                    <Button
                      variant="outline"
                      disabled={disabled}
                      aria-pressed={choices[name] === 'keep-current'}
                      onClick={() => chooseVersion(name, 'keep-current')}
                    >
                      Keep current value
                    </Button>
                  )}
                </section>
              ))}
        </div>
        {context.data?.record && (
          <RecordPreview
            collapsed
            record={context.data.record}
            title={item.title}
            location={context.data.location}
            flags={[]}
            hide={['tags', 'description', ...fields.keys()]}
          />
        )}
      </div>
      <footer className="sticky bottom-0 z-10 shrink-0 space-y-2 border-t border-border bg-muted px-4 py-2 md:static md:px-6">
        {stale && (
          <p role="alert" className="text-sm">
            Suggestions or content changed. Your draft is kept. Discard changes to load the latest
            review.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {unresolved && (
          <p role="status" className="text-sm">
            Choose one version or keep the current value for each conflicting field.
          </p>
        )}
        {emptyTranslation && (
          <p role="status" className="text-sm">
            Enter a translation, or remove this proposal.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            className="mr-auto min-h-10 px-2"
            disabled={busy || dirty}
            onClick={onSkip}
          >
            <SkipForward size={16} /> Skip
          </Button>
          {dirty && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setRemoved(new Set());
                setChoices({});
                setValues({});
                setDraftSource(null);
              }}
            >
              Discard changes
            </Button>
          )}
          {selected.length > 0 && !onlyPlaces && (
            <Button
              variant="outline"
              className="min-h-10 px-2"
              data-review-action="reject"
              disabled={disabled}
              onClick={() => submit('reject')}
            >
              {singleTag ? 'Reject tag' : 'Reject all'}
            </Button>
          )}
          {onlyPlaces ? (
            <Button
              variant="outline"
              disabled={disabled}
              data-review-action="reject"
              onClick={() => submit('reject')}
            >
              {singleTag ? 'Reject place tag' : 'Reject place tags'}
            </Button>
          ) : (
            <Button
              className="min-h-10 whitespace-normal px-2"
              data-review-action={selected.length ? 'approve' : 'reject'}
              disabled={
                disabled ||
                placeSelected ||
                unresolved ||
                emptyTranslation ||
                !context.data?.record ||
                context.isError ||
                context.isFetching
              }
              onClick={() => submit(selected.length ? 'approve' : 'reject')}
            >
              {busy
                ? 'Saving…'
                : selected.length
                  ? `Save & approve ${selectedCount} ${kind === 'tags' ? (selectedCount === 1 ? 'tag' : 'tags') : selectedCount === 1 ? 'change' : 'changes'}`
                  : 'Reject all proposals'}
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
