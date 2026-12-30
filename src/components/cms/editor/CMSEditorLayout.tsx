/**
 * CMSEditorLayout
 * Two-column editor layout for CMS content editing.
 * Main column (70%): field group tabs with rendered fields in card containers.
 * Sidebar (30%): WorkflowPanel, SEOPanel, MediaPanel, RevisionPanel (via EditorSidebar).
 * Header: sticky content type icon + label, title, Save/Reset/Close buttons (via EditorHeader).
 * Features: Ctrl/Cmd+S save shortcut, required-field progress bar, dark-mode aware.
 */

import { VenueAddressOnlyEditor } from '@/components/admin/review-workspace/VenueLocationOnlyReview';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import {
  FileText,
  List,
  MapPin,
  Image,
  Search,
  Settings,
  Heart,
  ExternalLink,
  Sparkles,
} from '@/components/icons';
import { useVenueOrganisation } from '@/hooks/useVenueOrganisation';
import { useCMSEditor } from '@/hooks/useCMSEditor';
import { useCMSWorkflow } from '@/hooks/useCMSWorkflow';
import {
  getContentType,
  getFieldsByGroup,
  getFieldGroups,
  getFieldGroupLabel,
} from '@/config/contentTypeRegistry';
import { FieldRenderer } from '@/components/cms/fields/FieldRenderer';
import { EditorHeader } from './EditorHeader';
import { EditorSidebar } from './EditorSidebar';
import { EntityAuditHistory } from '@/components/cms/EntityAuditHistory';
import { AIAssistDrawer } from '@/components/cms/AIAssistDrawer';
import { useEditorEnrich } from './hooks/useEditorEnrich';
import { useEditorQueue } from './hooks/useEditorQueue';
import { useEditorShortcuts } from './hooks/useEditorShortcuts';
import { toast } from 'sonner';
import type { FieldGroup, WorkflowState } from '@/types/cms';
import { resolvePublication } from '@/lib/cms/publication';
import type { EditorQueue } from '@/components/admin/shell/AdminShell';
import { brandColors } from '@/theme/brandColors';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import { Link, useSearchParams } from 'react-router';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { KnowledgeEditorialPanel } from './KnowledgeEditorialPanel';
import { PersonalityManualReceipts } from './PersonalityManualReceipts';
import { PersonalityPublicationRequest } from './PersonalityPublicationRequest';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';

/** Map field groups to Lucide icons for tab labels */
const fieldGroupIcons: Record<FieldGroup, React.ElementType> = {
  basic: FileText,
  details: List,
  location: MapPin,
  media: Image,
  seo: Search,
  settings: Settings,
  lgbtq: Heart,
  external: ExternalLink,
  relationships: List,
};

/** Map field groups to dot colors */
const fieldGroupColors: Record<FieldGroup, string> = {
  basic: 'hsl(var(--muted-foreground))',
  details: brandColors.main,
  location: 'hsl(var(--foreground))',
  media: 'hsl(var(--foreground) / 0.55)',
  seo: 'hsl(var(--muted-foreground))',
  settings: 'hsl(var(--muted-foreground))',
  lgbtq: 'hsl(var(--foreground))',
  external: 'hsl(var(--muted-foreground))',
  relationships: 'hsl(var(--muted-foreground))',
};

interface CMSEditorLayoutProps {
  contentType: string;
  itemId: string | null;
  /** When present, the editor runs in cockpit mode: N/M nav + approve/advance. */
  queue?: EditorQueue;
  initialValues?: Record<string, unknown>;
  legacyLocationId?: string;
  /** Jump to a position in the queue (cockpit prev/next + auto-advance). */
  onNavigate?: (index: number) => void;
  onClose: () => void;
  onSaved?: (id: string) => void;
}

export function CMSEditorLayout(props: CMSEditorLayoutProps) {
  const legacy = props.contentType === 'venues';
  const collection = getContentType(props.contentType);
  const editorContentType = collection?.editorContentType ?? props.contentType;
  const resolved = useVenueOrganisation(legacy ? props.itemId : null);
  if (legacy && props.itemId && !resolved.data) {
    return (
      <div className="p-8" role="status">
        {resolved.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              Could not open the organisation for this location.{' '}
              <Button variant="outline" onClick={() => void resolved.refetch()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <TrackLoader label="Opening organisation" />
        )}
      </div>
    );
  }
  const organisationId = resolved.data?.organisationId ?? null;
  return (
    <CMSEditorBody
      {...props}
      key={`${legacy ? 'organizations' : props.contentType}:${organisationId ?? props.itemId ?? 'new'}:${legacy ? (props.itemId ?? 'new') : ''}`}
      contentType={legacy ? 'organizations' : editorContentType}
      itemId={legacy ? organisationId : props.itemId}
      legacyLocationId={legacy ? (props.itemId ?? undefined) : undefined}
      initialValues={
        legacy && !props.itemId
          ? {
              roles: ['venue'],
              _locations: [
                {
                  name: '',
                  slug: '',
                  address: '',
                  city: '',
                  country: '',
                  category: 'other',
                  verified: false,
                  is_featured: false,
                },
              ],
            }
          : resolved.data?.draft
            ? resolved.data.draft
            : !props.itemId && collection?.editorContentType
              ? { ...collection.defaults, ...props.initialValues }
              : props.initialValues
      }
    />
  );
}

function CMSEditorBody({
  contentType,
  itemId,
  queue,
  onNavigate,
  onClose,
  onSaved,
  initialValues,
  legacyLocationId,
}: CMSEditorLayoutProps) {
  const config = getContentType(contentType);
  const [params, setParams] = useSearchParams();
  const { isAdmin, isModerator, loading: reviewRolesLoading } = useAdminRoles();
  const editorialType = contentType === 'unified_tags' || contentType === 'personalities';
  const supportsEditorial = editorialType && (isAdmin || isModerator);
  const editorialActive =
    editorialType &&
    (supportsEditorial || reviewRolesLoading) &&
    Boolean(itemId) &&
    params.get('editorTab') === 'editorial';
  const selectEditorTab = (value: string) => {
    if (value !== 'editorial') setActiveGroup(value as FieldGroup);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === 'editorial') next.set('editorTab', 'editorial');
        else if (next.get('editorTab') === 'editorial') next.delete('editorTab');
        return next;
      },
      { replace: true },
    );
  };

  const {
    state,
    setField,
    setFields,
    save,
    reset,
    refresh,
    retryLoad,
    setActiveGroup,
    metadata,
    metadataStatus,
  } = useCMSEditor({
    contentType,
    itemId,
    initialValues,
    onSaved,
    initialGroup: legacyLocationId ? 'location' : undefined,
  });

  // One resolver for every publication surface: the header, the Workflow
  // panel and ⌘Enter all read the record's own state (see lib/cms/publication).
  const publication = resolvePublication({
    contentTypeId: contentType,
    itemId: state.itemId,
    // The SAVED row: an unsaved edit to a status field is not yet publication.
    row: state.originalData,
    metadata,
    metadataStatus,
  });
  // Cockpit workflow transitions (approve / request changes). The queue feeds
  // items that are in `review`.
  // In the review cockpit the transition is a review decision, so it starts
  // from the sidecar's review request, not from the record's live state.
  const workflowState: WorkflowState | undefined = queue
    ? legacyLocationId
      ? 'review'
      : ((metadata?.workflow_state as WorkflowState | undefined) ?? 'review')
    : publication.kind === 'resolved'
      ? publication.state
      : undefined;
  const { transition, isTransitioning } = useCMSWorkflow(workflowState, config?.tableName);

  const titleValue = (config ? (state.data[config.titleField] as string) : '') ?? '';
  // Capture the pre-editor title ONCE and restore it only on unmount.
  // Capturing per-effect-run made `prev` hold a previously edited entity's
  // title (e.g. "Ellen DeGeneres") which then got restored onto the next
  // item's edit view. While a different item is (re)loading, keep hands off
  // the title — state.data still holds the previous entity.
  const initialTitleRef = useRef<string | null>(null);
  useEffect(() => {
    initialTitleRef.current = document.title;
    return () => {
      if (initialTitleRef.current !== null) document.title = initialTitleRef.current;
    };
  }, []);
  useEffect(() => {
    if (state.isLoading) return;
    const label = config?.label.singular ?? contentType;
    document.title = titleValue ? `${titleValue} | Queer Guide` : `New ${label} | Queer Guide`;
  }, [titleValue, config, contentType, state.isLoading]);

  // Field groups for tab navigation
  const fieldGroups = useMemo(() => getFieldGroups(contentType), [contentType]);

  // Current group's fields
  const activeFields = useMemo(
    () => getFieldsByGroup(contentType, state.activeGroup),
    [contentType, state.activeGroup],
  );

  // Required fields progress (% filled)
  const requiredProgress = useMemo(() => {
    if (!config) return 100;
    const requiredFields = config.fields.filter(
      (f) =>
        f.required &&
        !f.hidden &&
        // A conditionally-hidden field is not required, so progress never
        // stalls below 100% on a rule this record's shape cannot satisfy.
        (!f.visibleWhen || f.visibleWhen(state.data)),
    );
    if (requiredFields.length === 0) return 100;
    const filled = requiredFields.filter((f) => {
      const val = state.data[f.name];
      if (val === null || val === undefined || val === '') return false;
      if (Array.isArray(val) && val.length === 0) return false;
      return true;
    });
    return Math.round((filled.length / requiredFields.length) * 100);
  }, [config, state.data]);

  // ── Enrichment ────────────────────────────────────────────
  const { isEnriching, handleEnrich } = useEditorEnrich(contentType, config, state, setFields);

  // A standalone legacy location opens as an unsaved organisation. That
  // is an identity creation, not a plain location edit, on every save path.
  const createsLegacyOrganisation = Boolean(
    legacyLocationId && !state.itemId && contentType === 'organizations',
  );
  const [addressOnlyEditing, setAddressOnlyEditing] = useState(false);
  const saveWithIdentityConfirmation = useCallback(async () => {
    if (addressOnlyEditing) return false;
    if (
      createsLegacyOrganisation &&
      !window.confirm(
        'Saving creates and links a new organisation profile for this existing venue. It may become active. Continue? For a reviewed city/postal correction, use Correct location only in the Review Queue.',
      )
    )
      return false;
    return save();
  }, [createsLegacyOrganisation, addressOnlyEditing, save]);
  const handleSave = useCallback(async () => {
    await saveWithIdentityConfirmation();
  }, [saveWithIdentityConfirmation]);

  // ── Queue (cockpit) navigation + actions + [/]/⌘Enter loop ───────
  const {
    inQueue,
    queueIndex,
    queueTotal,
    isFirst,
    isLast,
    handlePrev,
    handleNext,
    handleApprove,
    handleRequestChanges,
  } = useEditorQueue({
    // A private proposal must never inherit the live-record publish shortcut.
    queue: editorialActive ? undefined : queue,
    onNavigate,
    onClose,
    // Legacy review queues still publish the location they queued.
    state: queue && legacyLocationId ? { ...state, itemId: legacyLocationId } : state,
    config: queue && legacyLocationId ? getContentType('venues') : config,
    save: saveWithIdentityConfirmation,
    transition,
    isTransitioning,
  });

  // ── Global shortcuts: ⌘S save, ⌘Enter publish (queue mode owns ⌘Enter) ──
  // Publishing must publish what the editor shows. Both the clicked Workflow
  // action and ⌘Enter go through this: unsaved edits are saved (and
  // validated) first, and a failed save stops the publish.
  const ensureSaved = useCallback(async () => {
    if (!state.isDirty) return true;
    return saveWithIdentityConfirmation();
  }, [state.isDirty, saveWithIdentityConfirmation]);

  const handlePublish = useCallback(async () => {
    if (!config || !state.itemId) return;
    if (publication.kind !== 'resolved' || publication.model === 'record') {
      toast.info('This record is live once saved. There is no separate publish step.');
      return;
    }
    if (!(await ensureSaved())) return;
    const ok = await transition(config.tableName, state.itemId, 'published');
    if (ok) {
      await refresh();
      toast.success('Published');
    } else toast.error('Could not publish. Check the workflow state and your permissions.');
  }, [config, state.itemId, publication, ensureSaved, transition, refresh]);

  useEditorShortcuts({
    publishEnabled: !inQueue && !editorialActive,
    isDirty: state.isDirty && !editorialActive,
    isSaving: state.isSaving,
    onSave: editorialActive ? () => {} : handleSave,
    onPublish: handlePublish,
  });

  // Curried field change handler
  const handleFieldChange = useCallback(
    (fieldName: string) => (value: unknown) => {
      setField(fieldName, value);
    },
    [setField],
  );

  // Jump to the field-group tab that owns a field (QualityPanel "Jump").
  const handleJumpToField = useCallback(
    (fieldName: string) => {
      const f = config?.fields.find((x) => x.name === fieldName);
      if (f?.group) setActiveGroup(f.group);
    },
    [config, setActiveGroup],
  );

  // ── AI Assist drawer ────────────────────────────────────────
  const [aiOpen, setAiOpen] = useState(false);
  const aiEnabled = Boolean(config?.aiAssist?.ops?.length);
  const handleAiApply = useCallback(
    (field: string, value: unknown) => {
      setField(field, value);
      toast.success(`AI applied to ${field}`);
    },
    [setField],
  );

  // ── Error / Loading states ───────────────────────────────────────

  if (!config) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Alert variant="destructive">
          <AlertDescription>
            Unknown content type: <strong>{contentType}</strong>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (state.isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 p-8">
        <TrackLoader size={40} label="Loading" />
        <p className="text-sm text-muted-foreground">
          Loading {config.label.singular.toLowerCase()}...
        </p>
      </div>
    );
  }

  if (state.errors._load) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Alert variant="destructive">
          <AlertDescription>{state.errors._load}</AlertDescription>
          <button type="button" className="min-h-11 underline" onClick={retryLoad}>Retry loading</button>
        </Alert>
      </div>
    );
  }

  // Color for progress bar based on completion
  const progressColor =
    requiredProgress === 100
      ? 'hsl(var(--foreground))'
      : requiredProgress >= 60
        ? 'hsl(var(--foreground) / 0.55)'
        : 'hsl(var(--destructive))';

  const visiblePanels = (config.extraPanels ?? []).filter(
    (p) =>
      (contentType !== 'guides' || p.id !== 'quest' || state.data.format === 'quest') &&
      (!p.visibleWhen || p.visibleWhen(state.data)),
  );
  const tabPanels = visiblePanels.filter((p) => p.group === state.activeGroup);
  const accordionPanels = visiblePanels.filter((p) => !p.group);

  return (
    <div className="flex min-w-0 flex-col h-full bg-background">
      {/* ── Sticky Header ──────────────────────────────────────── */}
      <div className="sticky top-0 z-20 flex-shrink-0">
        <EditorHeader
          reviewMode={editorialActive}
          contentType={config}
          state={state}
          publication={publication}
          onSave={handleSave}
          onReset={reset}
          onClose={onClose}
          onEnrich={handleEnrich}
          isEnriching={isEnriching}
          queueInfo={inQueue ? { index: queueIndex, total: queueTotal } : undefined}
          onPrev={handlePrev}
          onNext={handleNext}
          canPrev={inQueue && !isFirst}
          canNext={inQueue && !isLast}
          onApprove={handleApprove}
          onRequestChanges={handleRequestChanges}
          isTransitioning={isTransitioning}
        />

        {createsLegacyOrganisation && (
          <Alert className="mx-4 mt-2">
            <AlertDescription>
              This existing venue has no organisation. Saving here creates and links a new
              organisation profile. For a reviewed city or postal-code correction, use Correct
              location only in the Review Queue instead.
              {isAdmin && legacyLocationId && (
                <VenueAddressOnlyEditor
                  key={legacyLocationId}
                  venueId={legacyLocationId}
                  onEditingChange={setAddressOnlyEditing}
                />
              )}
            </AlertDescription>
          </Alert>
        )}
        {isAdmin && contentType === 'organizations' && itemId && (
          <div className="flex justify-end border-b border-border bg-background px-4 py-1">
            <Button asChild variant="ghost" size="sm">
              <Link to={`/admin/postfach?view=crm&org=${encodeURIComponent(itemId)}`}>
                CRM relationship
              </Link>
            </Button>
          </div>
        )}

        {/* ── Progress bar ─────────────────────────────────────── */}
        <div className="relative h-[3px] bg-border">
          <div
            className="h-[3px] transition-all duration-400 ease-in-out"
            style={{
              width: `${requiredProgress}%`,
              backgroundColor: progressColor,
            }}
          />
        </div>
      </div>

      {/* ── Error banners ───────────────────────────────────── */}
      {state.errors._conflict && (
        <Alert className="mx-4 mt-4 border-border text-foreground">
          <AlertDescription>{state.errors._conflict}</AlertDescription>
        </Alert>
      )}
      {state.errors._save && (
        <Alert variant="destructive" className="mx-4 mt-4">
          <AlertDescription>{state.errors._save}</AlertDescription>
        </Alert>
      )}

      {/* ── Body (main + sidebar) ───────────────────────────── */}
      <div
        className={`flex-1 min-w-0 grid grid-cols-1 items-start gap-6 ${editorialActive ? '' : 'lg:grid-cols-[minmax(0,1fr)_19rem]'}`}
      >
        {/* ── Main Column ─────────────────────────────────── */}
        <div className="min-w-0">
          <div className="rounded-container bg-card mt-4 overflow-hidden shadow-soft">
            {/* Group tabs */}
            <Tabs
              value={editorialActive ? 'editorial' : state.activeGroup}
              onValueChange={selectEditorTab}
            >
              <TabsList className="border-b border-border min-h-12 bg-card w-full justify-start flex-nowrap overflow-x-auto">
                {fieldGroups.map((group) => {
                  const GroupIcon = fieldGroupIcons[group];
                  const dotColor = fieldGroupColors[group];
                  // The badge used to count FIELDS, which reads like work to do
                  // and is not. It now only appears when a field in this tab
                  // failed validation, i.e. when it is actionable.
                  const errorCount = Object.keys(state.errors).filter(
                    (name) =>
                      !name.startsWith('_') &&
                      config.fields.some((f) => f.name === name && f.group === group),
                  ).length;

                  return (
                    <TabsTrigger
                      key={group}
                      value={group}
                      // Stable hook for tests: tab labels are per-type task
                      // names and change; the group key does not.
                      data-field-group={group}
                      className="min-h-12 shrink-0 normal-case font-medium text-sm gap-1.5 px-4"
                    >
                      <GroupIcon
                        style={{ width: 15, height: 15, color: dotColor }}
                        className="shrink-0"
                        aria-hidden
                      />
                      <span>
                        {contentType === 'organizations' && group === 'location'
                          ? 'Locations'
                          : getFieldGroupLabel(contentType, group)}
                      </span>
                      {errorCount > 0 && (
                        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-destructive text-destructive-foreground text-2xs font-bold leading-[18px] px-1">
                          {errorCount}
                          <span className="sr-only">
                            {errorCount === 1 ? ' field needs attention' : ' fields need attention'}
                          </span>
                        </span>
                      )}
                    </TabsTrigger>
                  );
                })}
                {supportsEditorial && state.itemId && (
                  <TabsTrigger
                    value="editorial"
                    className="min-h-12 shrink-0 px-4 text-sm font-medium"
                  >
                    Editorial review
                  </TabsTrigger>
                )}
              </TabsList>
            <TabsContent value={editorialActive ? 'editorial' : state.activeGroup} className="mt-0 p-4 sm:p-6">
              {editorialActive ? (
                <>
                  {state.isDirty && (
                    <p className="mb-4 text-sm">
                      You have unsaved live-content changes in another tab.
                    </p>
                  )}
                  {reviewRolesLoading ? (
                    <TrackLoader size={22} label="Loading review permissions" />
                  ) : (
                    <>
                      {contentType === 'personalities' && (
                        <>
                          <PersonalityPublicationRequest
                            entityId={state.itemId!}
                            savedRecord={state.originalData}
                            dirty={state.isDirty}
                            refresh={refresh}
                          />
                          {supportsEditorial && (
                            <PersonalityManualReceipts
                              canManageEvidence={supportsEditorial}
                              entityId={state.itemId!}
                              savedRecord={state.originalData}
                              dirty={state.isDirty}
                              refresh={refresh}
                            />
                          )}
                        </>
                      )}
                      <KnowledgeEditorialPanel
                        kind={contentType as 'unified_tags' | 'personalities'}
                        entityId={state.itemId!}
                      />
                    </>
                  )}
                </>
              ) : (
                <>
                  <div className="grid gap-4 sm:gap-6 grid-cols-1 sm:grid-cols-2">
                    {activeFields.map((field) => (
                      <div
                        key={field.name}
                        style={{
                          gridColumn: field.colSpan === 2 ? '1 / -1' : undefined,
                        }}
                      >
                        <div className="min-w-0">
                          <FieldRenderer
                            key={
                              field.type === 'redirect_domain' ? (state.itemId ?? 'new') : undefined
                            }
                            field={field}
                            value={state.data[field.name]}
                            onChange={handleFieldChange(field.name)}
                            error={state.errors[field.name]}
                            disabled={state.isSaving}
                            setFields={setFields}
                            onPersistedChange={refresh}
                            originalValues={state.originalData}
                            allValues={
                              legacyLocationId
                                ? {
                                    ...state.data,
                                    id: state.itemId,
                                    _editor_is_dirty: state.isDirty,
                                    _focused_location_id: legacyLocationId,
                                  }
                                : {
                                    ...state.data,
                                    id: state.itemId,
                                    _editor_is_dirty: state.isDirty,
                                  }
                            }
                          />
                        </div>
                      </div>
                    ))}

                    {activeFields.length === 0 && tabPanels.length === 0 && (
                      <div className="col-span-full py-12 text-center">
                        <p className="text-sm text-muted-foreground">No fields in this group.</p>
                      </div>
                    )}
                  </div>
                  {tabPanels.map((panel) => (
                    <section
                      key={panel.id}
                      aria-labelledby={`extra-panel-${panel.id}`}
                      className="mt-6 border-t border-border pt-6"
                    >
                      <ExtraPanelHeading panel={panel} />
                      {state.itemId ? (
                        panel.render(state.itemId, refresh)
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Save this {config.label.singular.toLowerCase()} once to add{' '}
                          {panel.label.toLowerCase()}.
                        </p>
                      )}
                    </section>
                  ))}
                </>
              )}
            </TabsContent>
            </Tabs>
          </div>
          {!editorialActive && state.itemId && accordionPanels.length > 0 && (
            <Accordion type="multiple" className="mt-6 rounded-container bg-card p-4">
              {accordionPanels.map((panel) => (
                <AccordionItem key={panel.id} value={panel.id}>
                  <AccordionTrigger>{panel.label}</AccordionTrigger>
                  <AccordionContent>
                    <ExtraPanelNote panel={panel} />
                    {panel.render(state.itemId!, refresh)}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </div>

        {/* ── Sidebar ─────────────────────────────────────── */}
        {!editorialActive && (
          <div className="min-w-0 mt-4">
            <EditorSidebar
              contentType={contentType}
              itemId={state.itemId ?? itemId}
              metadata={metadata}
              metadataStatus={metadataStatus}
              savedRecord={state.originalData}
              onJumpToGroup={setActiveGroup}
              ensureSaved={ensureSaved}
              onWorkflowChange={refresh}
              dirty={state.isDirty}
              qualitySource={state.data}
              onApplyField={setField}
              onJumpToField={handleJumpToField}
              autoRunQuality={
                inQueue ||
                new URLSearchParams(window.location.search).get('queue') === 'cms-quality'
              }
            />
            {config && state.itemId && (
              <div className="p-4 pt-0">
                <EntityAuditHistory sourceTable={config.tableName} sourceId={state.itemId} />
              </div>
            )}
          </div>
        )}
      </div>

      {aiEnabled && !editorialActive && (
        <>
          <Button
            onClick={() => setAiOpen(true)}
            className="fixed bottom-6 right-6 z-30 normal-case font-semibold"
          >
            <Sparkles size={16} className="mr-1" />
            AI Assist
          </Button>
          {config && (
            <AIAssistDrawer
              open={aiOpen}
              onClose={() => setAiOpen(false)}
              config={config}
              recordId={state.itemId ?? itemId ?? 'new'}
              source={state.data}
              onApply={handleAiApply}
            />
          )}
        </>
      )}
    </div>
  );
}

type ExtraPanel = NonNullable<ReturnType<typeof getContentType>>['extraPanels'] extends
  Array<infer P> | undefined
  ? P
  : never;

/**
 * Every extra panel saves its own rows as you edit. Saying so beside the panel
 * is the save contract: the header Save/Reset cover the form fields only.
 */
function ExtraPanelNote({ panel }: { panel: ExtraPanel }) {
  return (
    <p className="mb-4 text-xs text-muted-foreground">
      {panel.description ? `${panel.description} ` : ''}
      Changes here save on their own. The header Save and Reset do not include them.
    </p>
  );
}

function ExtraPanelHeading({ panel }: { panel: ExtraPanel }) {
  return (
    <div className="mb-4">
      <h3 id={`extra-panel-${panel.id}`} className="text-title font-semibold">
        {panel.label}
      </h3>
      <ExtraPanelNote panel={panel} />
    </div>
  );
}
