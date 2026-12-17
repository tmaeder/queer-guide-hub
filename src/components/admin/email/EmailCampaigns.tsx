import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { EmailExperiments } from './EmailExperiments';
import { EmailCatalogBlocks, type PublicReference } from './EmailCatalogBlocks';
import { reviewDocument } from './emailDocument';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
export interface Campaign {
  id: string;
  name: string;
  status: string;
  version: number;
  review_state: string;
  topic: string;
  template_key: string;
  locale: string | null;
  scheduled_at: string | null;
  segment_id: string | null;
}
interface Audience {
  id: string;
  version: number;
  status: string;
  scanned: number;
  matched: number;
  eligible_at_capture: number;
  started_at: string;
  completed_at: string | null;
  excluded: Record<string, number>;
  sample: {
    id: string;
    email: string;
    captured_reason: string;
    current_reason: string;
    evaluated_at: string;
  }[];
}
interface Detail {
  campaign: Campaign;
  delivery?: {
    queued_count: number;
    send_at: string;
    outcomes: Record<string, number>;
  } | null;
  version: {
    content: {
      subject: string;
      html_content: string;
      text_content: string;
      catalog_references?: PublicReference[];
      resolved_locale?: string;
      locale_fallback?: boolean;
    };
  } | null;
  versions: { version: number; created_at: string }[];
  reviews: { version: number; action: string; created_at: string }[];
  audiences: Audience[];
  catalog?: {
    evaluated_at: string;
    blocks: { kind: string; id: string; available: boolean; title?: string; url?: string }[];
  };
}
interface Props {
  campaigns: Campaign[];
  templates: { template_key: string; name: string; is_active: boolean }[];
  refresh: () => Promise<void>;
  audienceRevision: number;
  deliveryEnabled?: boolean;
}
const selectStyle =
  'min-h-10 w-full rounded-element border border-input bg-background px-4 text-sm';

function campaignStage(campaign: Campaign) {
  if (campaign.status === 'queued') return 'Submitted for delivery';
  if (campaign.status === 'cancelled') return 'Cancelled';
  if (campaign.review_state === 'approved') return 'Approved';
  if (campaign.review_state === 'submitted') return 'In review';
  if (campaign.review_state === 'changes_requested') return 'Changes requested';
  return 'Draft';
}
export function EmailCampaigns({
  campaigns,
  templates,
  refresh,
  audienceRevision,
  deliveryEnabled = false,
}: Props) {
  const uid = useId(),
    revision = useRef(0),
    detailRequest = useRef(0),
    audienceRequest = useRef(0);
  const [selected, setSelected] = useState<Campaign | null>(null),
    [detail, setDetail] = useState<Detail | null>(null);
  const [editorOpen, setEditorOpen] = useState(campaigns.length === 0);
  const [confirmSend, setConfirmSend] = useState(false);
  const [name, setName] = useState(''),
    [template, setTemplate] = useState(''),
    [topic, setTopic] = useState('newsletter');
  const [locale, setLocale] = useState(''),
    [schedule, setSchedule] = useState(''),
    [segment, setSegment] = useState('');
  const [segments, setSegments] = useState<
    { id: string; name: string; version: number; status: string }[]
  >([]);
  const [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState<string | null>(null),
    [segmentError, setSegmentError] = useState(false);
  const [catalog, setCatalog] = useState<PublicReference[]>([]);
  const [audienceCount, setAudienceCount] = useState<number | null>(null);
  const loadSegments = useCallback(async () => {
    const request = ++audienceRequest.current;
    try {
      const r = await supabase.functions.invoke('email-admin?resource=segments', { method: 'GET' });
      if (request !== audienceRequest.current) return;
      if (r.error || !Array.isArray(r.data?.segments)) throw new Error('audiences');
      setSegments(r.data.segments);
      setSegmentError(false);
    } catch {
      if (request === audienceRequest.current) setSegmentError(true);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Refresh saved audiences after an explicit editor save.
    void loadSegments();
  }, [loadSegments, audienceRevision]);
  useEffect(() => {
    const r = revision,
      d = detailRequest,
      a = audienceRequest;
    return () => {
      ++r.current;
      ++d.current;
      ++a.current;
    };
  }, []);
  function change() {
    ++revision.current;
    setDirty(true);
    setNotice(null);
    setAudienceCount(null);
  }
  function reset(showEditor = true) {
    setEditorOpen(showEditor);
    ++revision.current;
    ++detailRequest.current;
    setSelected(null);
    setDetail(null);
    setName('');
    setTemplate('');
    setTopic('newsletter');
    setLocale('');
    setSchedule('');
    setSegment('');
    setCatalog([]);
    setDirty(false);
    setConflict(false);
    setNotice(null);
    setAudienceCount(null);
  }
  async function open(c: Campaign, edit = false) {
    const request = ++detailRequest.current;
    const editorRevision = revision.current;
    if (edit) setBusy(true);
    try {
      const r = await supabase.functions.invoke(
        `email-admin?resource=campaign&id=${encodeURIComponent(c.id)}`,
        { method: 'GET' },
      );
      if (request !== detailRequest.current || (edit && editorRevision !== revision.current))
        return;
      if (r.error || !r.data?.campaign) throw new Error('detail');
      setDetail(r.data);
      if (edit) {
        setEditorOpen(true);
        const current = r.data.campaign as Campaign;
        ++revision.current;
        setSelected(current);
        setName(current.name);
        setTemplate(current.template_key);
        setTopic(current.topic);
        setLocale(current.locale || '');
        setSegment(current.segment_id || '');
        setCatalog(r.data.version?.content?.catalog_references ?? []);
        if (current.scheduled_at) {
          const d = new Date(current.scheduled_at);
          d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
          setSchedule(d.toISOString().slice(0, 16));
        } else setSchedule('');
        setDirty(false);
        setConflict(false);
        setAudienceCount(null);
        setNotice(null);
      }
    } catch {
      if (request === detailRequest.current)
        setNotice('Could not load the campaign. Your edits are preserved.');
    } finally {
      if (edit && request === detailRequest.current) setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || conflict) return;
    const request = revision.current;
    setBusy(true);
    setNotice(null);
    try {
      const r = await supabase.functions.invoke('email-admin', {
        body: {
          action: 'campaign-save',
          name: name.trim(),
          template_key: template,
          topic,
          locale: locale || null,
          scheduled_at: schedule ? new Date(schedule).toISOString() : null,
          segment_id: segment || null,
          catalog_references: catalog,
          ...(selected ? { id: selected.id, expected_version: selected.version } : {}),
        },
      });
      if (request !== revision.current) return;
      if (r.error) {
        if (r.error.context?.status === 409) {
          setConflict(true);
          setNotice(
            'Another administrator changed this campaign. Your edits are preserved. Reload the saved version or keep your edits as a new draft.',
          );
        } else
          setNotice(
            'Could not save the campaign. Check the active template and audience, then retry. Your edits are preserved.',
          );
        return;
      }
      if (!r.data?.campaign?.id || !Number.isInteger(r.data.campaign.version))
        throw new Error('save');
      const saved = {
        id: r.data.campaign.id,
        version: r.data.campaign.version,
        name: name.trim(),
        template_key: template,
        topic,
        locale: locale || null,
        scheduled_at: schedule || null,
        segment_id: segment || null,
        status: r.data.campaign.status,
        review_state: r.data.campaign.review_state,
      };
      setSelected(saved);
      setDirty(false);
      setNotice(
        `Draft saved as version ${saved.version}. Prior approval does not carry over to this revision.`,
      );
      await refresh();
      await open(saved);
      setEditorOpen(false);
    } catch {
      if (request === revision.current)
        setNotice('Could not save the campaign. Your edits are preserved; retry when ready.');
    } finally {
      if (request === revision.current) setBusy(false);
    }
  }
  async function operation(
    c: Campaign,
    action: 'campaign-review' | 'campaign-cancel' | 'campaign-snapshot' | 'campaign-send',
    decision?: string,
  ) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await supabase.functions.invoke('email-admin', {
        body: {
          action,
          id: c.id,
          expected_version: c.version,
          ...(decision ? { decision } : {}),
          ...(action === 'campaign-send' ? { confirm: true } : {}),
        },
      });
      if (r.error) {
        const payload = await r.error.context?.json?.().catch(() => null);
        setNotice(
          payload?.error ??
            (r.error.context?.status === 409
              ? 'The campaign changed. Refresh its details before taking this action.'
              : 'Could not complete this action. Refresh the campaign and retry.'),
        );
        return;
      }
      if (action === 'campaign-cancel' && selected?.id === c.id && !dirty) reset(false);
      await refresh();
      await open(c);
      setNotice(
        action === 'campaign-snapshot'
          ? 'Audience snapshot queued. Refresh details to see eligible subscribers.'
          : action === 'campaign-cancel'
            ? 'Campaign cancelled. Pending messages will be stopped.'
            : action === 'campaign-send'
              ? `${r.data?.delivery?.queued_count ?? 0} messages queued for delivery.`
              : 'Review decision saved.',
      );
    } catch {
      setNotice('Could not complete this action. Refresh the campaign and retry.');
    } finally {
      setBusy(false);
    }
  }
  async function count() {
    const request = revision.current;
    setBusy(true);
    setNotice(null);
    try {
      const r = await supabase.functions.invoke('email-admin', {
        body: segment
          ? { action: 'segment-preview', id: segment, topic, locale: locale || null, limit: 1 }
          : { action: 'audience-count', topic, locale: locale || null },
      });
      if (request !== revision.current) return;
      if (r.error) throw new Error('count');
      setAudienceCount(segment ? r.data.preview.eligible : r.data.eligible);
    } catch {
      if (request === revision.current)
        setNotice('Could not count the audience. Retry before relying on this preview.');
    } finally {
      if (request === revision.current) setBusy(false);
    }
  }
  const content = detail?.version?.content;
  const audience = detail?.audiences.find(
    (item) => item.version === detail.campaign.version && item.status === 'ready',
  );
  const eligible = audience?.eligible_at_capture ?? 0;
  const canEdit = detail && !['queued', 'cancelled'].includes(detail.campaign.status);
  const canSend =
    !!detail &&
    canEdit &&
    deliveryEnabled &&
    !dirty &&
    detail.campaign.review_state === 'approved' &&
    eligible > 0;
  const scheduled =
    detail?.campaign.scheduled_at && new Date(detail.campaign.scheduled_at) > new Date();
  return (
    <section
      className="grid gap-4 xl:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]"
      aria-label="Campaign preparation"
    >
      <section
        aria-label="Saved campaigns"
        className="rounded-container border border-border-hairline bg-background p-4"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Campaign library</h2>
          <Button size="sm" disabled={busy || dirty} onClick={() => reset()}>
            New campaign
          </Button>
        </div>
        {!campaigns.length ? (
          <AdminEmpty noun="campaigns" variant="inline" />
        ) : (
          <ul className="divide-y divide-border-hairline">
            {campaigns.map((campaign) => (
              <li key={campaign.id} className="space-y-2 py-2">
                <button
                  type="button"
                  aria-label={`Review ${campaign.name}`}
                  aria-current={detail?.campaign.id === campaign.id ? 'true' : undefined}
                  className="grid w-full gap-2 rounded-element p-2 text-left hover:bg-muted aria-[current=true]:bg-muted"
                  disabled={busy}
                  onClick={() => {
                    if (!dirty) setEditorOpen(false);
                    void open(campaign);
                  }}
                >
                  <span className="break-words font-medium">{campaign.name}</span>
                  <span className="flex flex-wrap items-center gap-2 text-13 text-muted-foreground">
                    <Badge variant="secondary">{campaignStage(campaign)}</Badge>
                    {campaign.topic.replaceAll('_', ' ')}
                  </span>
                </button>
                {campaign.status !== 'queued' && campaign.status !== 'cancelled' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || dirty}
                    aria-label={`Edit draft ${campaign.name}`}
                    onClick={() => void open(campaign, true)}
                  >
                    Edit draft
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="min-w-0 space-y-4">
        {notice && (
          <p
            role="status"
            className="rounded-element border border-border-hairline bg-muted p-4 text-sm"
          >
            {notice}
          </p>
        )}
        {editorOpen && (
          <form
            onSubmit={save}
            className="space-y-4 rounded-container border border-border-hairline bg-background p-4 sm:p-6"
          >
            <h2 className="font-sans text-title font-bold">
              {selected ? 'Edit campaign draft' : 'Prepare a campaign'}
            </h2>
            {conflict && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => selected && void open(selected, true)}
                >
                  Reload saved campaign
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    ++revision.current;
                    setSelected(null);
                    setConflict(false);
                    setDirty(true);
                    setNotice(null);
                  }}
                >
                  Keep as new draft
                </Button>
              </div>
            )}
            <fieldset disabled={busy} className="space-y-4">
              <div>
                <Label htmlFor={`${uid}-name`}>Campaign name</Label>
                <Input
                  id={`${uid}-name`}
                  required
                  maxLength={200}
                  value={name}
                  onChange={(e) => {
                    change();
                    setName(e.target.value);
                  }}
                />
              </div>
              <div>
                <Label htmlFor={`${uid}-template`}>Saved email template</Label>
                <select
                  id={`${uid}-template`}
                  required
                  className={selectStyle}
                  value={template}
                  onChange={(e) => {
                    change();
                    setTemplate(e.target.value);
                  }}
                >
                  <option value="">Choose an active template</option>
                  {templates
                    .filter((t) => t.is_active)
                    .map((t) => (
                      <option key={t.template_key} value={t.template_key}>
                        {t.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <Label htmlFor={`${uid}-audience`}>Saved audience</Label>
                <select
                  id={`${uid}-audience`}
                  className={selectStyle}
                  value={segment}
                  onChange={(e) => {
                    change();
                    setSegment(e.target.value);
                  }}
                >
                  <option value="">All eligible subscriptions for this topic</option>
                  {segment && !segments.some((s) => s.id === segment) && (
                    <option value={segment} disabled>
                      Saved audience unavailable — choose an active audience
                    </option>
                  )}
                  {segments
                    .filter((s) => s.status === 'active' || s.id === segment)
                    .map((s) => (
                      <option key={s.id} value={s.id} disabled={s.status !== 'active'}>
                        {s.name} · Version {s.version}
                        {s.status !== 'active' ? ' · Archived' : ''}
                      </option>
                    ))}
                </select>
                {segmentError && (
                  <p role="alert" className="text-sm">
                    Saved audiences could not load.{' '}
                    <button
                      type="button"
                      className="underline underline-offset-4"
                      onClick={() => void loadSegments()}
                    >
                      Retry audiences
                    </button>
                  </p>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor={`${uid}-topic`}>Subscribed topic</Label>
                  <select
                    id={`${uid}-topic`}
                    className={selectStyle}
                    value={topic}
                    onChange={(e) => {
                      change();
                      setTopic(e.target.value);
                    }}
                  >
                    <option value="newsletter">Newsletter</option>
                    <option value="product_updates">Product updates</option>
                    <option value="events">Events</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor={`${uid}-locale`}>Language code (optional)</Label>
                  <Input
                    id={`${uid}-locale`}
                    value={locale}
                    placeholder="All languages"
                    onChange={(e) => {
                      change();
                      setLocale(e.target.value);
                    }}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor={`${uid}-schedule`}>Send date (local time)</Label>
                <Input
                  id={`${uid}-schedule`}
                  type="datetime-local"
                  value={schedule}
                  onChange={(e) => {
                    change();
                    setSchedule(e.target.value);
                  }}
                />
                <p className="mt-2 text-sm text-muted-foreground">
                  Leave blank to send after you confirm delivery.
                </p>
              </div>
              <EmailCatalogBlocks
                value={catalog}
                onChange={(value) => {
                  change();
                  setCatalog(value);
                }}
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={conflict || !name.trim() || !template}>
                  {busy ? 'Saving…' : 'Save draft'}
                </Button>
                <Button type="button" variant="outline" onClick={() => void count()}>
                  Preview audience count
                </Button>
                {dirty && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => (selected ? void open(selected, true) : reset())}
                  >
                    Discard edits
                  </Button>
                )}
                {detail && !dirty && (
                  <Button type="button" variant="ghost" onClick={() => setEditorOpen(false)}>
                    Close editor
                  </Button>
                )}
              </div>
              {audienceCount !== null && (
                <p className="text-sm" role="status">
                  {audienceCount} currently eligible subscriptions. Eligibility can change.
                </p>
              )}
            </fieldset>
          </form>
        )}
        {!editorOpen && !detail && (
          <p className="rounded-container border border-border-hairline p-4 text-sm text-muted-foreground">
            Select a campaign to review or start a draft.
          </p>
        )}
        {detail && (
          <section
            aria-label="Campaign review"
            className="space-y-4 rounded-container border border-border-hairline bg-background p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="break-words font-sans text-title font-bold">
                  {detail.campaign.name}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {campaignStage(detail.campaign)} · Version {detail.campaign.version}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void open(detail.campaign)}
                >
                  Refresh details
                </Button>
                {detail.campaign.status !== 'cancelled' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || dirty}
                    onClick={() => void operation(detail.campaign, 'campaign-cancel')}
                  >
                    Cancel campaign
                  </Button>
                )}
              </div>
            </div>
            <div
              className="flex flex-wrap items-center gap-2 text-13"
              aria-label="Campaign progress"
            >
              <Badge variant="secondary">
                {detail.campaign.review_state === 'approved' ? 'Approved' : 'Review pending'}
              </Badge>
              <Badge variant="outline">
                {audience ? `${eligible} eligible at capture` : 'Audience pending'}
              </Badge>
              <Badge variant="outline">
                {detail.delivery ? 'Delivery queued' : 'Awaiting send'}
              </Badge>
            </div>
            {detail.delivery && (
              <section
                aria-label="Delivery summary"
                className="space-y-2 rounded-element bg-muted p-4 text-sm"
              >
                <p>
                  <strong>{detail.delivery.queued_count} queued</strong> ·{' '}
                  {new Date(detail.delivery.send_at).toLocaleString()}
                </p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(detail.delivery.outcomes).map(([status, count]) => (
                    <Badge key={status} variant="secondary">
                      {count} {status}
                    </Badge>
                  ))}
                </div>
              </section>
            )}
            {content ? (
              <>
                <h3 className="font-semibold">{content.subject}</h3>
                {content.resolved_locale && (
                  <p className="text-sm text-muted-foreground">
                    Saved content locale: {content.resolved_locale}
                    {content.locale_fallback ? ' · Fallback used' : ''}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  Template variables remain placeholders. Remote images and links are disabled in
                  this preview.
                </p>
                <iframe
                  title="Campaign content preview"
                  sandbox=""
                  srcDoc={reviewDocument(content.html_content)}
                  className="h-96 w-full border border-border bg-white"
                />
                <details>
                  <summary className="cursor-pointer text-sm font-semibold">Plain text</summary>
                  <pre className="mt-4 whitespace-pre-wrap break-words font-sans text-sm">
                    {content.text_content || 'This template uses automatic plain-text generation.'}
                  </pre>
                </details>
              </>
            ) : (
              <p role="alert">
                This draft has no content snapshot. Edit and save it before review.
              </p>
            )}
            {detail.campaign.status !== 'cancelled' && content && (
              <div className="flex flex-wrap gap-2">
                {['draft', 'changes_requested'].includes(detail.campaign.review_state) && (
                  <Button
                    disabled={busy || dirty}
                    onClick={() => void operation(detail.campaign, 'campaign-review', 'submit')}
                  >
                    Submit for review
                  </Button>
                )}
                {detail.campaign.review_state === 'submitted' && (
                  <>
                    <Button
                      disabled={busy || dirty}
                      onClick={() => void operation(detail.campaign, 'campaign-review', 'approve')}
                    >
                      Approve this version
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy || dirty}
                      onClick={() =>
                        void operation(detail.campaign, 'campaign-review', 'request_changes')
                      }
                    >
                      Request changes
                    </Button>
                  </>
                )}
                <Button
                  variant="outline"
                  disabled={busy || dirty || !!audience}
                  onClick={() => void operation(detail.campaign, 'campaign-snapshot')}
                >
                  Collect audience snapshot
                </Button>
                {deliveryEnabled && (
                  <Button disabled={!canSend || busy} onClick={() => setConfirmSend(true)}>
                    {scheduled ? 'Schedule campaign' : 'Send campaign'}
                  </Button>
                )}
              </div>
            )}
            {!!detail.catalog?.blocks.length && (
              <section className="space-y-4" aria-label="Current public campaign blocks">
                <h3 className="font-semibold">Current public catalog content</h3>
                <p className="text-sm text-muted-foreground">
                  Checked {new Date(detail.catalog.evaluated_at).toLocaleString()}. Reference IDs
                  belong to the saved version; these titles resolve from current public records.
                </p>
                {detail.catalog.blocks.map((block) => (
                  <div key={`${block.kind}:${block.id}`} className="border-b border-border pb-4">
                    <p className="break-words text-sm">
                      {block.available ? block.title : `${block.kind} no longer publicly available`}
                    </p>
                    {block.available && block.url && (
                      <a
                        href={block.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm underline underline-offset-4"
                      >
                        View public record
                      </a>
                    )}
                  </div>
                ))}
              </section>
            )}
            <EmailExperiments
              campaign={detail.campaign}
              templates={templates}
              ready={detail.audiences.some(
                (a) => a.version === detail.campaign.version && a.status === 'ready',
              )}
            />

            <details>
              <summary className="cursor-pointer text-sm font-semibold">
                Version and review history
              </summary>
              <ul className="mt-4 space-y-2 text-sm">
                {detail.versions.map((v) => (
                  <li key={v.version}>
                    Version {v.version} saved {new Date(v.created_at).toLocaleString()}
                  </li>
                ))}
                {detail.reviews.map((r, i) => (
                  <li key={`${r.version}-${i}`}>
                    Version {r.version} · {r.action.replaceAll('_', ' ')} ·{' '}
                    {new Date(r.created_at).toLocaleString()}
                  </li>
                ))}
              </ul>
            </details>
            <section
              className="space-y-4 border-t border-border pt-4"
              aria-label="Campaign audience snapshots"
            >
              <h3 className="font-semibold">Audience snapshots</h3>
              {!detail.audiences.length ? (
                <p className="text-sm text-muted-foreground">
                  No audience has been collected for this campaign.
                </p>
              ) : (
                detail.audiences.map((a) => (
                  <div key={a.id} className="space-y-4 border-b border-border pb-4">
                    <p className="text-sm">
                      Version {a.version} · {a.status} · {a.scanned} subscriptions scanned
                    </p>
                    <p className="text-sm">
                      {a.matched} matched · {a.eligible_at_capture} eligible at capture
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Started {new Date(a.started_at).toLocaleString()}
                      {a.completed_at
                        ? ` · Finished ${new Date(a.completed_at).toLocaleString()}`
                        : ' · Collection resumes automatically each minute'}
                    </p>
                    {Object.entries(a.excluded).map(([reason, count]) => (
                      <p key={reason} className="text-sm">
                        {count} excluded: {reason.replaceAll('_', ' ')}
                      </p>
                    ))}
                    {!!a.sample.length && (
                      <details>
                        <summary className="cursor-pointer text-sm font-semibold">
                          Contact evidence (up to 25)
                        </summary>
                        <ul className="mt-4 divide-y divide-border">
                          {a.sample.map((s) => (
                            <li key={s.id} className="space-y-2 py-2 text-sm">
                              <p className="break-all">{s.email}</p>
                              <p>
                                At capture: {s.captured_reason.replaceAll('_', ' ')} · Now:{' '}
                                {s.current_reason.replaceAll('_', ' ')}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ))
              )}
            </section>
          </section>
        )}
        {detail && (
          <AlertDialog open={confirmSend} onOpenChange={setConfirmSend}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {scheduled ? 'Schedule this campaign?' : 'Send this campaign?'}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {detail.campaign.name} will go to up to {eligible} subscribers
                  {scheduled
                    ? ` on ${new Date(detail.campaign.scheduled_at!).toLocaleString()}`
                    : ''}
                  . Consent and suppressions are checked again before each send.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Back to review</AlertDialogCancel>
                <AlertDialogAction
                  disabled={!canSend || busy}
                  onClick={() => void operation(detail.campaign, 'campaign-send')}
                >
                  {scheduled ? 'Confirm schedule' : 'Confirm send'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </section>
  );
}
