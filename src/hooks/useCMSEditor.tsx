import { sidecarSeedFromRecord, type MetadataLoadStatus } from '@/lib/cms/publication';
import { invalidateManagedOptions } from '@/hooks/useManagedOptions';
/**
 * useCMSEditor - Core CMS editing hook
 * Handles loading, saving, dirty tracking, conflict detection, and auto-revision.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import { withPrivateEmail } from '@/lib/cms/privateEmail';
import { toast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { getContentType } from '@/config/contentTypeRegistry';
import {
  unsavedLocationEdit,
  validateOrganisationLocations,
} from '@/lib/cms/organisationLocations';
import { validateAgainstRegistry } from '@/lib/cms/zodFromFields';
import type { EditorState, CMSContentMetadata, FieldGroup, FieldUpdateOptions } from '@/types/cms';
import { hotelLocationPatch, matchesHotelLocationSnapshot } from '@/lib/cms/hotelLocation';

/**
 * Turn a resolver refusal code into something an editor can act on.
 *
 * The codes come from `city_resolve_or_create`. They are deliberately narrow —
 * each one names a specific missing piece of evidence — so the message can tell
 * the admin what to supply rather than just reporting a failure.
 */
function refusalMessage(reason?: string): string {
  switch (reason) {
    case 'ambiguous':
      return 'A city already exists within 2 km of these coordinates. Open that record instead, or move the coordinates if this is genuinely a different place.';
    case 'insufficient_evidence':
      return 'Add coordinates or a Wikidata ID before saving. Without a location this record cannot be told apart from an existing city later.';
    case 'country_contradiction':
      return 'The country in the name does not match the selected country. Fix one of them.';
    case 'no_country':
      return 'Select a country first.';
    default:
      return `Could not create this city${reason ? ` (${reason})` : ''}.`;
  }
}

interface UseCMSEditorOptions {
  contentType: string;
  itemId: string | null;
  /** Auto-save interval in ms (0 = disabled) */
  autoSaveInterval?: number;
  initialValues?: Record<string, unknown>;
  initialGroup?: FieldGroup;
  onSaved?: (id: string) => void;
}

interface UseCMSEditorReturn {
  retryLoad: () => void;
  state: EditorState;
  /** Update a single field */
  setField: (name: string, value: unknown) => void;
  /** Update multiple fields at once */
  setFields: (fields: Record<string, unknown>, options?: FieldUpdateOptions) => void;
  /** Save changes to the database */
  save: () => Promise<boolean>;
  /** Reset form to original data */
  reset: () => void;
  /** Refresh server state after publication changes while retaining unsaved fields. */
  refresh: () => Promise<void>;
  /** Set the active field group tab */
  setActiveGroup: (group: FieldGroup) => void;
  /** Metadata for CMS features */
  metadata: CMSContentMetadata | null;
  /** Whether the sidecar read succeeded ('error' is not the same as "no sidecar"). */
  metadataStatus: MetadataLoadStatus;
  /** Update CMS metadata (workflow, SEO, etc.) */
  updateMetadata: (updates: Partial<CMSContentMetadata>) => Promise<void>;
}

export function useCMSEditor({
  contentType,
  itemId,
  autoSaveInterval = 0,
  initialValues,
  initialGroup,
  onSaved,
}: UseCMSEditorOptions): UseCMSEditorReturn {
  const { user } = useAuth();
  const config = getContentType(contentType);
  const autoSaveTimer = useRef<ReturnType<typeof setInterval>>();
  const serverUpdatedAt = useRef<string | null>(null);
  // Per-field dirty tracking — updated on every setField/setFields with a
  // single-field compare, replacing full-record JSON.stringify per keystroke.
  // Also the source of the UPDATE delta: only these fields are submitted.
  const dirtyFieldsRef = useRef<Set<string>>(new Set());

  const [state, setState] = useState<EditorState>({
    contentType,
    itemId,
    data: { ...config?.defaults, ...initialValues },
    originalData: { ...config?.defaults, ...initialValues },
    isDirty: false,
    isSaving: false,
    isLoading: !!itemId,
    errors: {},
    activeGroup: initialGroup ?? config?.fieldGroupOrder?.[0] ?? 'basic',
    metadata: undefined,
  });

  const [metadata, setMetadata] = useState<CMSContentMetadata | null>(null);
  // A failed sidecar read must not look like "no sidecar": the first would
  // make us create one over a row we could not see.
  const [metadataStatus, setMetadataStatus] = useState<MetadataLoadStatus>(
    itemId ? 'loading' : 'loaded',
  );

  // ── Load content ───────────────────────────────────────────────

  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    if (!itemId || !config) return;
    let current = true;
    const timeout = setTimeout(() => {
      current = false;
      setState(prev => ({ ...prev, isLoading: false, errors: { _load: 'Loading timed out. Please retry.' } }));
    }, 15000);
    void loadContent(() => current).finally(() => clearTimeout(timeout));
    return () => {
      current = false;
      clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- config/loadContent derived from contentType, re-run on itemId/contentType change
  }, [itemId, contentType, loadAttempt]);

  const loadContent = useCallback(async (isCurrent: () => boolean) => {
    if (!itemId || !config) return;

    setState((prev) => ({ ...prev, isLoading: true }));

    try {
      // Fetch content from source table
      const { data: loaded, error } = config.editorApi
        ? { data: await config.editorApi.load(itemId), error: null }
        : config.editorRpc
          ? await untypedRpc(config.editorRpc.load, { p_id: itemId })
          : await supabase
              .from(config.tableName as 'venues')
              .select('*')
              .eq(config.primaryKey, itemId)
              .single();

      if (error) throw error;
      if (!isCurrent()) return;
      if (!loaded) throw new Error('Content not found');
      // Direct table reads come back without private columns; RPC editors return them.
      const data =
        config.editorApi || config.editorRpc
          ? (loaded as Record<string, unknown>)
          : await withPrivateEmail(config.tableName, loaded as Record<string, unknown>);
      if (!isCurrent()) return;

      serverUpdatedAt.current = (data.updated_at as string) || null;
      dirtyFieldsRef.current = new Set();

      // Fetch CMS metadata if exists
      setMetadataStatus('loading');
      const { data: meta, error: metaError } = await supabase
        .from('cms_content_metadata' as 'venues')
        .select('*')
        .eq('source_table', config.tableName)
        .eq('source_id', itemId)
        .maybeSingle();

      if (!isCurrent()) return;
      setMetadata(metaError ? null : (meta as CMSContentMetadata | null));
      setMetadataStatus(metaError ? 'error' : 'loaded');

      setState((prev) => ({
        ...prev,
        data: { ...data },
        originalData: { ...data },
        isDirty: false,
        isLoading: false,
        errors: {},
        metadata: meta as unknown as CMSContentMetadata | undefined,
      }));
    } catch (error) {
      if (!isCurrent()) return;
      console.error('Error loading content:', error);
      setState((prev) => ({
        ...prev,
        isLoading: false,
        errors: { _load: 'Failed to load content' },
      }));
    }
  }, [itemId, config]);

  const refresh = useCallback(async () => {
    const id = state.itemId ?? itemId;
    if (!config || !id) return;
    const { data, error } = config.editorApi
      ? await config.editorApi.load(id).then(
          (data) => ({ data, error: null }),
          (error) => ({ data: null, error }),
        )
      : config.editorRpc
        ? await untypedRpc(config.editorRpc.load, { p_id: id })
        : await untypedFrom(config.tableName).select('*').eq(config.primaryKey, id).single();
    if (error || !data) {
      setState((prev) => ({
        ...prev,
        errors: {
          ...prev.errors,
          _save: 'Publication changed, but the editor could not refresh. Reload before saving.',
        },
      }));
      return;
    }
    const server =
      config.editorApi || config.editorRpc
        ? (data as Record<string, unknown>)
        : await withPrivateEmail(config.tableName, data as Record<string, unknown>);
    serverUpdatedAt.current = server.updated_at as string;
    if (server._cms_metadata) setMetadata(server._cms_metadata as CMSContentMetadata);
    else if (contentType === 'guides')
      setMetadata((prev) =>
        prev
          ? { ...prev, workflow_state: server.status as CMSContentMetadata['workflow_state'] }
          : prev,
      );
    setState((prev) => {
      const merged = { ...server };
      const nextDirty = new Set<string>();
      for (const key of dirtyFieldsRef.current) {
        merged[key] = prev.data[key];
        if (JSON.stringify(merged[key]) !== JSON.stringify(server[key])) nextDirty.add(key);
      }
      dirtyFieldsRef.current = nextDirty;
      return { ...prev, data: merged, originalData: server, isDirty: nextDirty.size > 0 };
    });
  }, [config, state.itemId, itemId, contentType]);

  // ── Field updates ──────────────────────────────────────────────

  const setFields = useCallback(
    (fields: Record<string, unknown>, options?: FieldUpdateOptions) => {
      setState((prev) => {
        if (
          options?.expectedValues &&
          !matchesHotelLocationSnapshot(prev.data, options.expectedValues)
        )
          return prev;
        const patch =
          contentType === 'hotels'
            ? hotelLocationPatch(prev.data, fields, options?.validatedHotelPosition)
            : fields;
        const newData = { ...prev.data, ...patch };
        // The short-link domain arrives asynchronously. Resolve the initial
        // placeholder without clearing edits made while the request was in flight.
        const originalData =
          contentType === 'redirects' &&
          !prev.itemId &&
          options?.resolveDomainDefault &&
          prev.originalData.domain_id === prev.data.domain_id
            ? { ...prev.originalData, domain_id: patch.domain_id }
            : prev.originalData;
        for (const [name, value] of Object.entries(patch)) {
          if (JSON.stringify(value) === JSON.stringify(originalData[name])) {
            dirtyFieldsRef.current.delete(name);
          } else {
            dirtyFieldsRef.current.add(name);
          }
        }
        return {
          ...prev,
          data: newData,
          originalData,
          isDirty: dirtyFieldsRef.current.size > 0,
        };
      });
    },
    [contentType],
  );

  const setField = useCallback(
    (name: string, value: unknown) => setFields({ [name]: value }),
    [setFields],
  );

  // ── Save ───────────────────────────────────────────────────────

  const save = useCallback(async (): Promise<boolean> => {
    if (!config || !user) return false;

    // Run validation — Zod schema (registry-derived) + legacy custom validate
    const errorMap: Record<string, string> = {};
    const validationData = config.editorRpc
      ? {
          ...state.data,
          ...Object.fromEntries(
            ['website', 'email', 'phone']
              .filter((key) => state.data[key] === '')
              .map((key) => [key, null]),
          ),
        }
      : state.data;
    const zodResult = validateAgainstRegistry(config, validationData);
    if (!zodResult.ok) {
      for (const issue of zodResult.issues) {
        if (!errorMap[issue.field]) errorMap[issue.field] = issue.message;
      }
    }
    if (config.validate) {
      const result = config.validate(state.data);
      if (!result.isValid) {
        result.errors.forEach((e) => {
          errorMap[e.field] = e.message;
        });
      }
    }
    if (config.editorRpc && (!state.itemId || dirtyFieldsRef.current.has('_locations'))) {
      const locationError = validateOrganisationLocations(
        state.data._locations ?? [],
        state.originalData._locations,
      );
      if (locationError) errorMap._locations = locationError;
    }
    if (Object.keys(errorMap).length > 0) {
      const errorGroup = config.fields.find((field) => errorMap[field.name])?.group;
      setState((prev) => ({
        ...prev,
        errors: errorMap,
        activeGroup: errorGroup ?? prev.activeGroup,
      }));
      return false;
    }

    setState((prev) => ({ ...prev, isSaving: true, errors: {} }));

    try {
      // Prepare data (strip read-only, virtual and system fields). UPDATEs
      // submit only the dirty-field delta — smaller payloads, fewer trigger
      // side effects.
      //
      // Virtual fields have no column on this table, so including one makes
      // PostgREST reject the ENTIRE statement with PGRST204 and take the
      // legitimate fields down with it. That is what happened to
      // queer_villages.city: picking a city marked `city` dirty, the write
      // 400'd, and the city_id the picker had just resolved was lost. The
      // picker's real output is the FK it sets through `relatedFields`, which
      // is a genuine column and still saves.
      const readOnlyFields = new Set(config.fields.filter((f) => f.readOnly).map((f) => f.name));
      const virtualFields = new Set(config.fields.filter((f) => f.virtual).map((f) => f.name));
      const systemFields = new Set(['id', 'created_at', 'created_by', '_cms_metadata']);
      let saveData: Record<string, unknown> = {};

      for (const [key, value] of Object.entries(state.data)) {
        if (readOnlyFields.has(key) || virtualFields.has(key) || systemFields.has(key)) continue;
        if ((state.itemId ?? itemId) && !dirtyFieldsRef.current.has(key)) continue;
        saveData[key] = value;
      }

      if (config.editorApi?.prepareSave) saveData = config.editorApi.prepareSave(saveData);

      if (
        (state.itemId ?? itemId) &&
        Object.keys(saveData).length === 0 &&
        !dirtyFieldsRef.current.has('_locations')
      ) {
        // Nothing editable changed — no write needed.
        setState((prev) => ({ ...prev, isDirty: false, isSaving: false }));
        return true;
      }

      // Add updated_at
      if (config.writeUpdatedAt !== false) saveData.updated_at = new Date().toISOString();

      const effectiveId = state.itemId ?? itemId;
      let savedId = effectiveId;
      let serverRow: Record<string, unknown> | null = null;

      if (config.editorApi) {
        serverRow = await config.editorApi.save(
          effectiveId,
          saveData,
          effectiveId ? serverUpdatedAt.current : null,
        );
        if (!serverRow?.id) throw new Error('No record returned from save');
        savedId = serverRow.id as string;
      } else if (config.editorRpc) {
        const { data: saved, error } = await untypedRpc(config.editorRpc.save, {
          p_id: effectiveId,
          p_data: saveData,
          p_locations:
            !effectiveId || dirtyFieldsRef.current.has('_locations')
              ? (state.data._locations ?? [])
              : null,
          p_expected_updated_at: effectiveId ? serverUpdatedAt.current : null,
        });
        if (error) throw error;
        if (!saved) throw new Error('No record returned from save');
        serverRow = saved as Record<string, unknown>;
        savedId = serverRow.id as string;
        if (serverRow._cms_metadata) setMetadata(serverRow._cms_metadata as CMSContentMetadata);
      } else if (effectiveId) {
        // UPDATE with optimistic concurrency: the row must still carry the
        // updated_at we loaded — zero rows back means someone else saved in
        // between (or the row is gone). Replaces the old pre-save SELECT
        // round-trip. Selecting the row back also surfaces any DB-side
        // mutation (e.g. BEFORE triggers like sanitize_website_field).
        let update = supabase
          .from(config.tableName as 'venues')
          .update(saveData)
          .eq(config.primaryKey, effectiveId);
        if (serverUpdatedAt.current) {
          update = update.eq('updated_at', serverUpdatedAt.current);
        }
        const { data: updatedRows, error } = await update.select('*');

        if (error) throw error;
        if (!updatedRows || updatedRows.length === 0) {
          setState((prev) => ({
            ...prev,
            isSaving: false,
            errors: {
              _conflict: 'This item was modified by someone else. Please reload and try again.',
            },
          }));
          return false;
        }
        serverRow = updatedRows[0] as unknown as Record<string, unknown>;
      } else {
        // INSERT
        if (user && config.writeCreatedBy !== false) {
          saveData[config.createdByColumn ?? 'created_by'] = user.id;
        }

        if (config.createRpc) {
          // Creation is owned by an RPC, because a plain insert here can only
          // be stopped by a unique index — and for `cities` every unique index
          // keys on the string, so a second spelling of a city we already have
          // passes all of them. The RPC probes aliases and the Wikidata QID
          // too, and answers 'refused' when it cannot tell two candidates
          // apart. A refusal is a save error the editor must show: silently
          // continuing would be the guess the RPC exists to avoid.
          const { data: rpcData, error: rpcError } = await untypedRpc(
            config.createRpc.fn,
            config.createRpc.args(saveData),
          );
          if (rpcError) throw rpcError;

          const row = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as {
            city_id?: string;
            id?: string;
            action?: string;
            reason?: string;
          } | null;
          const resolvedId = row?.city_id ?? row?.id ?? null;

          if (!row || row.action === 'refused' || !resolvedId) {
            setState((prev) => ({
              ...prev,
              isSaving: false,
              errors: { _conflict: refusalMessage(row?.reason) },
            }));
            return false;
          }

          savedId = resolvedId;
          const { data: fetched } = await supabase
            .from(config.tableName as 'venues')
            .select('*')
            .eq(config.primaryKey, resolvedId)
            .maybeSingle();
          serverRow = (fetched ?? null) as unknown as Record<string, unknown> | null;

          // 'matched' means the resolver found an existing row rather than
          // creating one. The editor is now editing that row, and saying so is
          // the point — the alternative is an admin believing they created a
          // city and later finding their edits on a different one.
          if (row.action === 'matched' || row.action === 'raced') {
            toast({
              title: 'Opened the existing record',
              description: 'A city with this identity already exists — your edits apply to it.',
            });
          }
        } else {
          const { data: inserted, error } = await supabase
            .from(config.tableName as 'venues')
            .insert(saveData)
            .select('*')
            .single();

          if (error) throw error;
          savedId = (inserted as { id: string }).id;
          serverRow = inserted as unknown as Record<string, unknown>;
          // INSERT RETURNING precedes quality staging in AFTER INSERT triggers.
          if (
            savedId &&
            [
              'cms_pages',
              'guides',
              'organizations',
              'events',
              'marketplace_brands',
              'marketplace_listings',
              'milestones',
              'personalities',
            ].includes(config.tableName)
          ) {
            const fresh = await untypedFrom(config.tableName)
              .select('*')
              .eq('id', savedId)
              .single();
            if (fresh.data) serverRow = fresh.data;
          }
        }
      }

      if (serverRow && !config.editorApi && !config.editorRpc)
        serverRow = await withPrivateEmail(config.tableName, serverRow);

      // Detect silently-dropped fields (e.g. sanitize_website_field nulls
      // blocked-domain URLs). Warn the user instead of pretending the save
      // wrote what they typed.
      const droppedFields: string[] = [];
      let droppedLocationField: string | null = null;
      if (serverRow) {
        const websiteTransferred = ['website', 'website_url'].some((field) => {
          const value = saveData[field];
          if (typeof value !== 'string' || !value.trim() || serverRow?.[field] !== null)
            return false;
          const url = /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
          return ['social', 'social_links', 'social_media'].some((field) => {
            const links = serverRow?.[field];
            return (
              links &&
              typeof links === 'object' &&
              !Array.isArray(links) &&
              Object.values(links).includes(url)
            );
          });
        });
        for (const [key, submitted] of Object.entries(saveData)) {
          if (key === 'updated_at' || key === 'created_by') continue;
          if (websiteTransferred && ['website', 'website_url', 'website_domain'].includes(key))
            continue;
          const server = serverRow[key];
          const wasNonEmpty = submitted !== null && submitted !== undefined && submitted !== '';
          const isNullOnServer = server === null || server === undefined;
          if (wasNonEmpty && isNullOnServer) {
            droppedFields.push(key);
          }
        }
        // A cleared hotel pin must come back cleared, too. Do not report
        // success if a server trigger retained or replaced either coordinate.
        if (contentType === 'hotels' && ('latitude' in saveData || 'longitude' in saveData)) {
          for (const field of ['latitude', 'longitude']) {
            const expected = state.data[field];
            const stored = serverRow[field];
            if (
              !droppedFields.includes(field) &&
              (expected == null
                ? stored != null
                : stored == null || Number(expected) !== Number(stored))
            )
              droppedFields.push(field);
          }
        }
        // Locations are written by a column allowlist on the server. An edit it
        // does not know must not be reported as saved.
        if (config.editorRpc && dirtyFieldsRef.current.has('_locations')) {
          droppedLocationField = unsavedLocationEdit(
            state.data._locations,
            state.originalData._locations,
            serverRow._locations,
          );
          if (droppedLocationField) droppedFields.push('_locations');
        }
      }

      // Metadata upsert is fire-and-forget: it swallows its own errors and
      // should not sit between the user and the "Saved" state.
      //
      // Revisions and the audit row used to be written here too, and both were
      // measurably not working. `cms_revisions` held 28 rows across seven
      // months and four content types with max(revision_number) = 1, because a
      // client-side read-then-increment against a UNIQUE index turns a race
      // into a swallowed 23505; and it snapshotted the client's form state
      // rather than the row the server stored. The trail is now written by a
      // database trigger, which also sees the ~5,400 machine writes a day this
      // path could never have known about.
      //
      // The sidecar this creates used to say `workflow_state: 'draft'`
      // unconditionally. DB triggers copy that onto organizations.status and
      // guides.status, so saving a live record that had no sidecar yet
      // unpublished it. It is now seeded from the row the server returned
      // (the authority on publication), skipped when the row carries no
      // signal or the sidecar read failed, and inserted with
      // ignoreDuplicates so it can never overwrite a row it did not see.
      if (savedId && !config.editorRpc && !metadata && metadataStatus === 'loaded') {
        const bookkeepingId = savedId;
        const seed = sidecarSeedFromRecord(config.id, serverRow ?? saveData);
        if (seed) {
          void (async () => {
            const now = new Date().toISOString();
            const { data: newMeta } = await supabase
              .from('cms_content_metadata' as 'venues')
              .upsert(
                {
                  source_table: config.tableName,
                  source_id: bookkeepingId,
                  ...seed,
                  last_edited_by: user.id,
                  last_edited_at: now,
                  updated_at: now,
                },
                { onConflict: 'source_table,source_id', ignoreDuplicates: true },
              )
              .select()
              .maybeSingle();

            if (newMeta) setMetadata(newMeta as unknown as CMSContentMetadata);
          })();
        }
      }

      // Update server timestamp from the row we got back, falling back
      // to what we sent if the select didn't return updated_at.
      const serverUpdatedAtNext =
        (serverRow?.updated_at as string | undefined) ?? (saveData.updated_at as string);
      serverUpdatedAt.current = serverUpdatedAtNext;

      // Reconcile UI with what the database actually stored. If a BEFORE
      // trigger silently rewrote a field, the user must see that.
      const reconciledData = serverRow ? { ...serverRow } : { ...state.data };

      const dropErrors: Record<string, string> = {};
      if (droppedFields.length > 0) {
        for (const f of droppedFields) {
          dropErrors[f] =
            f === '_locations' && droppedLocationField
              ? `${droppedLocationField} was not saved.`
              : 'Value was rejected by the server (e.g. blocked URL) and not saved';
        }
        dropErrors._save = `These fields were not saved: ${droppedFields.join(', ')}`;
      }

      dirtyFieldsRef.current = new Set();
      setState((prev) => ({
        ...prev,
        itemId: savedId,
        data: reconciledData,
        originalData: { ...reconciledData },
        isDirty: false,
        isSaving: false,
        errors: dropErrors,
      }));

      invalidateManagedOptions();
      if (droppedFields.length === 0 && savedId) onSaved?.(savedId);
      return droppedFields.length === 0;
    } catch (error) {
      console.error('Error saving content:', error);
      setState((prev) => ({
        ...prev,
        isSaving: false,
        errors: { _save: `Failed to save: ${(error as Error).message}` },
      }));
      return false;
    }
  }, [
    config,
    contentType,
    state.data,
    state.itemId,
    state.originalData._locations,
    itemId,
    user,
    metadata,
    metadataStatus,
    onSaved,
  ]);

  // ── Reset ──────────────────────────────────────────────────────

  const reset = useCallback(() => {
    dirtyFieldsRef.current = new Set();
    setState((prev) => ({
      ...prev,
      data: { ...prev.originalData },
      isDirty: false,
      errors: {},
    }));
  }, []);

  // ── Group navigation ───────────────────────────────────────────

  const setActiveGroup = useCallback((group: FieldGroup) => {
    setState((prev) => ({ ...prev, activeGroup: group }));
  }, []);

  // ── Metadata management ────────────────────────────────────────

  const updateMetadata = useCallback(
    async (updates: Partial<CMSContentMetadata>) => {
      if (!itemId || !config) return;

      try {
        const metaData = {
          source_table: config.tableName,
          source_id: itemId,
          ...updates,
          last_edited_by: user?.id,
          last_edited_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        if (metadata) {
          // Update existing
          const { data, error } = await supabase
            .from('cms_content_metadata' as 'venues')
            .update(metaData)
            .eq('id', metadata.id)
            .select()
            .single();

          if (error) throw error;
          setMetadata(data as unknown as CMSContentMetadata);
        } else {
          // Insert new — seeded so creating the sidecar changes nothing.
          if (metadataStatus !== 'loaded') throw new Error('Publication status not loaded');
          const { data, error } = await supabase
            .from('cms_content_metadata' as 'venues')
            .insert({
              ...(sidecarSeedFromRecord(config.id, state.data) ?? {}),
              ...metaData,
              created_at: new Date().toISOString(),
            })
            .select()
            .single();

          if (error) throw error;
          setMetadata(data as unknown as CMSContentMetadata);
        }
      } catch (error) {
        console.error('Error updating metadata:', error);
      }
    },
    [itemId, config, metadata, metadataStatus, state.data, user],
  );

  // ── Auto-save ──────────────────────────────────────────────────

  useEffect(() => {
    if (autoSaveInterval <= 0 || !state.isDirty) return;

    autoSaveTimer.current = setInterval(() => {
      if (state.isDirty && !state.isSaving) {
        save();
      }
    }, autoSaveInterval);

    return () => {
      if (autoSaveTimer.current) clearInterval(autoSaveTimer.current);
    };
  }, [autoSaveInterval, state.isDirty, state.isSaving, save]);

  return {
    state,
    setField,
    setFields,
    save,
    reset,
    refresh,
    retryLoad: () => setLoadAttempt(n => n + 1),
    setActiveGroup,
    metadata,
    metadataStatus,
    updateMetadata,
  };
}
