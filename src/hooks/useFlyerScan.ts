/**
 * useFlyerScan — Manages the flyer scan lifecycle: stage → upload → analyze →
 * map to form fields. Supports multiple flyers, multiple pages per flyer
 * (front + back) and multiple items per flyer.
 *
 * Speed: a page is resized and uploaded the moment it is added, while the user
 * is still photographing the back side, so pressing Scan only has to analyze;
 * flyers are analyzed in parallel.
 *
 * Resilience: every network step goes through `runResilient` (deadlines,
 * retries, waiting out offline / a locked screen), the screen is kept awake
 * while work runs, analyze calls carry an idempotency key, and with `persist`
 * the whole session survives the browser discarding the tab.
 */

import type { DateQuestion } from '../../supabase/functions/_shared/scan-event-date';
import { useState, useCallback, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { isAcceptedFile, MAX_PAGES_PER_SCAN } from '@/lib/fileExtractors';
import { extractFileContent } from '@/lib/extractFileContent';
import { deletePublicImage, uploadImageToR2 } from '@/lib/uploadImageToR2';
import { CancelledError, mapWithConcurrency, runResilient } from '@/lib/scanResilience';
import { clearScanSession, loadScanSession, saveScanSession } from '@/lib/scanSessionStore';
import { useScreenWakeLock } from '@/hooks/useScreenWakeLock';
import {
  validateFile,
  toUploadError,
  makeUploadError,
  logUploadError,
  type UploadError,
} from '@/lib/uploadErrors';
import { normalizeAndValidateUrl } from '@/utils/url';

/**
 * Recover the real HTTP status + error message from a Supabase `FunctionsHttpError`.
 * `invoke` only exposes a generic message; the edge function's `{ error }` body and
 * status code live on `error.context` (the Response). Without this, every analyze
 * failure collapses to a generic 500 "our side" message.
 */
async function enrichFnError(fnError: unknown): Promise<Error & { status?: number }> {
  const ctx = (fnError as { context?: Response }).context;
  let status: number | undefined;
  let message: string | undefined;
  if (ctx && typeof ctx.status === 'number') {
    status = ctx.status;
    try {
      const body = await ctx.clone().json();
      message = body?.error || body?.message;
    } catch {
      /* non-JSON body — keep the generic message */
    }
  }
  const err = new Error(message || (fnError as Error)?.message || 'analyze failed') as Error & {
    status?: number;
  };
  err.status = status;
  // Keep FunctionsFetchError / FunctionsRelayError: they mark a retryable transport failure.
  const name = (fnError as Error)?.name;
  if (name) err.name = name;
  return err;
}

/** Keep scanned URLs only when they validate; otherwise drop to avoid pre-filling garbage. */
/** A readable reason for a failed `community_submissions` insert. */
export function submissionErrorMessage(error: {
  message?: string;
  code?: string;
  details?: string | null;
}): string {
  const message = error.message?.trim() ?? '';
  const badUrl = message.match(/invalid_url:([a-z_]+)/i);
  if (badUrl) return `The link in "${badUrl[1]}" is not a valid public web address.`;
  if (message) return error.code ? `${message} (${error.code})` : message;
  return error.code ? `Submission rejected (${error.code})` : 'Submission rejected';
}

function safeScannedUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const result = normalizeAndValidateUrl(value);
  return result.ok ? result.value : undefined;
}

// ── Types ─────────────────────────────────────────────────────────────

export interface ExtractedField {
  value: unknown;
  confidence: number;
  source: string;
}

export interface VenueCandidate {
  id: string;
  name: string;
  score: number;
  address: string;
  city: string;
  city_id: string | null;
  country_id: string | null;
  latitude: number | null;
  longitude: number | null;
}

export type DetectedType = 'event' | 'venue' | 'hotel' | 'organization' | 'news' | 'marketplace';

export interface TagSuggestion {
  slug: string;
  label: string;
  confidence: number;
  source: 'vocab' | 'extracted' | 'marker';
  preselected: boolean;
}

export interface DuplicateMatch {
  id: string;
  title: string;
  score: number;
  type: DetectedType;
  city?: string | null;
}

export interface FlyerScanItem {
  detected_type: DetectedType;
  fields: Record<string, ExtractedField>;
  /** Date parts the flyer does not print; the submitter has to answer. */
  date_question?: DateQuestion | null;
  tag_suggestions?: TagSuggestion[];
  matches: {
    venue_candidates: VenueCandidate[];
    city: { id: string; name: string } | null;
    country: { id: string; name: string } | null;
    duplicates?: DuplicateMatch[];
    // Back-compat (older responses): superseded by `duplicates`.
    duplicate_events: Array<{ id: string; title: string; start_date: string; score: number }>;
    duplicate_venues: Array<{ id: string; name: string; score: number }>;
  };
}

/** content_type values match the submissionRegistry ids the manual form uses. */
export const CONTENT_TYPE_BY_DETECTED: Record<DetectedType, string> = {
  event: 'event',
  venue: 'venue',
  hotel: 'hotel',
  organization: 'organization',
  news: 'news',
  marketplace: 'product',
};

/** Target table for an enrich link, by the matched duplicate's type. */
export const TABLE_BY_DETECTED: Record<DetectedType, string> = {
  event: 'events',
  venue: 'venues',
  hotel: 'venues',
  organization: 'organizations',
  news: 'news_articles',
  marketplace: 'marketplace_listings',
};

export interface BuiltSubmission {
  content_type: string;
  data: Record<string, unknown>;
  submission_intent: 'create' | 'enrich';
  proposed_link_id: string | null;
  proposed_link_table: string | null;
}

export interface FlyerScanResult {
  scan_id: string | null;
  items: FlyerScanItem[];
  raw_text: string;
  language: string;
  processing_time_ms: number;
  source_file: string;
  image_url: string | null;
  /** Pages read together for this result (front + back, multi-page flyer). */
  page_count?: number;
}

export type ScanState = 'idle' | 'staging' | 'uploading' | 'analyzing' | 'results' | 'error';

export type PageStatus = 'preparing' | 'uploading' | 'ready' | 'failed';

/** One photo / file. Pages of one group are read together as one flyer. */
export interface ScanPage {
  id: string;
  fileName: string;
  /** 'pending' until the file has been read. */
  mode: 'pending' | 'image' | 'text';
  previewUrl: string | null;
  status: PageStatus;
  imageUrl?: string;
  text?: string;
  error?: UploadError;
}

/** A flyer: its pages go to analyze-flyer in ONE call, so front and back are merged. */
export interface ScanGroup {
  id: string;
  /** Idempotency key: a retry of the same flyer returns the stored result. */
  scanId: string;
  pages: ScanPage[];
}

export type GroupProgress = 'queued' | 'uploading' | 'analyzing' | 'done' | 'failed';

/** 'retrying': a request failed or was interrupted and is being repeated. */
export type ConnectionState = 'ok' | 'offline' | 'retrying';

export interface AddFilesResult {
  added: number;
  /** Files dropped because the flyer already had the maximum number of pages. */
  overflow: number;
}

export interface UseFlyerScanOptions {
  /**
   * Keep an unfinished scan on the device under this surface name, so a tab
   * the phone discarded comes back where it was. Omit for transient surfaces.
   */
  persist?: string;
}

const UPLOAD_TIMEOUT_MS = 45_000;
const ANALYZE_TIMEOUT_MS = 120_000;
/** Pages prepared (resized + uploaded) at once while the user stages more. */
const PREPARE_CONCURRENCY = 2;
/** Flyers analyzed at once; the server reads a flyer's pages in parallel too. */
const ANALYZE_CONCURRENCY = 2;

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function createLimiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

function revoke(url: string | null | undefined) {
  if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
}

function previewFor(file: Blob): string | null {
  if (!file.type.startsWith('image/') || typeof URL.createObjectURL !== 'function') return null;
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function isSettled(p: ScanPage) {
  return p.status === 'ready' || p.status === 'failed';
}

interface AnalyzeBody {
  image_urls?: string[];
  text?: string;
  page_url?: string;
  client_scan_id: string;
  pages_belong_together?: boolean;
}

// ── Hook ──────────────────────────────────────────────────────────────

export function useFlyerScan(options: UseFlyerScanOptions = {}) {
  const { persist } = options;
  const { user } = useAuth();
  const [scanState, setScanState] = useState<ScanState>('idle');
  const [results, setResults] = useState<FlyerScanResult[]>([]);
  const [error, setError] = useState<UploadError | null>(null);
  const [currentFileIndex, setCurrentFileIndex] = useState(0);
  const [totalFiles, setTotalFiles] = useState(0);
  const [groups, setGroupsState] = useState<ScanGroup[]>([]);
  const [groupProgress, setGroupProgress] = useState<Record<string, GroupProgress>>({});
  const [failedGroups, setFailedGroups] = useState(0);
  const [connection, setConnection] = useState<ConnectionState>('ok');
  const [restored, setRestored] = useState(false);

  // Async work reads the latest groups through this ref, never a stale closure.
  const groupsRef = useRef<ScanGroup[]>([]);
  /** Source for each page: the original File until read, then the resized image. */
  const sourcesRef = useRef(new Map<string, Blob>());
  /** Settles when a page is ready or failed; the scan awaits these. */
  const prepRef = useRef(new Map<string, Promise<void>>());
  const cancelRef = useRef(new AbortController());
  const limiterRef = useRef(createLimiter(PREPARE_CONCURRENCY));
  const lastUrlRef = useRef<{ url: string; scanId: string } | null>(null);
  const retryingRef = useRef(0);
  const hydratedRef = useRef(!persist);
  const scanningRef = useRef(false);

  const setGroups = useCallback((update: (prev: ScanGroup[]) => ScanGroup[]) => {
    groupsRef.current = update(groupsRef.current);
    setGroupsState(groupsRef.current);
  }, []);

  const updatePage = useCallback(
    (pageId: string, patch: Partial<ScanPage>) => {
      setGroups((prev) =>
        prev.map((g) =>
          g.pages.some((p) => p.id === pageId)
            ? { ...g, pages: g.pages.map((p) => (p.id === pageId ? { ...p, ...patch } : p)) }
            : g,
        ),
      );
    },
    [setGroups],
  );

  // ── Connection state ────────────────────────────────────────────────

  const busy =
    scanState === 'uploading' ||
    scanState === 'analyzing' ||
    groups.some((g) => g.pages.some((p) => !isSettled(p)));

  useScreenWakeLock(busy);

  useEffect(() => {
    if (!busy || typeof window === 'undefined') return;
    const sync = () =>
      setConnection(
        navigator.onLine === false ? 'offline' : retryingRef.current > 0 ? 'retrying' : 'ok',
      );
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, [busy]);

  /** Wrap one network step: retries, deadlines, offline/lock-screen recovery. */
  const resilient = useCallback(
    async <T>(task: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> => {
      let retried = false;
      try {
        return await runResilient(task, {
          timeoutMs,
          attempts: 3,
          signal: cancelRef.current.signal,
          onRetry: () => {
            if (!retried) {
              retried = true;
              retryingRef.current++;
            }
            setConnection(navigator.onLine === false ? 'offline' : 'retrying');
          },
        });
      } finally {
        if (retried) {
          retryingRef.current = Math.max(0, retryingRef.current - 1);
          if (retryingRef.current === 0) setConnection('ok');
        }
      }
    },
    [],
  );

  // ── Page preparation (read → resize → upload), in the background ────

  const uploadPage = useCallback(
    (pageId: string): Promise<void> => {
      const blob = sourcesRef.current.get(pageId);
      if (!blob) {
        updatePage(pageId, {
          status: 'failed',
          error: makeUploadError('UPLOAD_FAILED', 'page source missing'),
        });
        return Promise.resolve();
      }
      const signal = cancelRef.current.signal;
      updatePage(pageId, { status: 'uploading', error: undefined });
      const work = limiterRef.current(async () => {
        try {
          const url = await resilient(
            (sig) => uploadImageToR2(blob, 'flyer-scans', { signal: sig }),
            UPLOAD_TIMEOUT_MS,
          );
          if (!signal.aborted) updatePage(pageId, { status: 'ready', imageUrl: url });
        } catch (err) {
          if (signal.aborted || err instanceof CancelledError) return;
          const ue = toUploadError(err, { phase: 'upload' });
          logUploadError(ue, { phase: 'upload', pageId });
          updatePage(pageId, { status: 'failed', error: ue });
        }
      });
      prepRef.current.set(pageId, work);
      return work;
    },
    [resilient, updatePage],
  );

  const preparePage = useCallback(
    (groupId: string, pageId: string): Promise<void> => {
      const source = sourcesRef.current.get(pageId);
      const signal = cancelRef.current.signal;
      updatePage(pageId, { status: 'preparing', error: undefined });
      // Reading takes a limiter slot; the uploads it leads to take their own
      // slots afterwards (holding one while waiting for another would deadlock).
      const work = (async () => {
        if (!source) {
          updatePage(pageId, {
            status: 'failed',
            error: makeUploadError('UPLOAD_FAILED', 'page source missing'),
          });
          return;
        }
        let content;
        try {
          content = await limiterRef.current(() => extractFileContent(source as File));
        } catch (err) {
          if (signal.aborted) return;
          const ue = toUploadError(err, { phase: 'extract' });
          logUploadError(ue, { phase: 'extract', pageId });
          updatePage(pageId, { status: 'failed', error: ue });
          return;
        }
        if (signal.aborted) return;
        if (content.mode === 'text') {
          updatePage(pageId, { mode: 'text', text: content.text, status: 'ready' });
          return;
        }
        const blobs = content.imageBlobs ?? (content.imageBlob ? [content.imageBlob] : []);
        if (blobs.length === 0) {
          updatePage(pageId, {
            status: 'failed',
            error: makeUploadError('UNREADABLE_FILE', 'no image'),
          });
          return;
        }
        sourcesRef.current.set(pageId, blobs[0]);
        // A scanned PDF can carry several pages: page 1 stays on this tile,
        // the rest join the same flyer (up to the per-scan cap).
        const extraIds: string[] = [];
        setGroups((prev) =>
          prev.map((g) => {
            if (g.id !== groupId) return g;
            const at = g.pages.findIndex((p) => p.id === pageId);
            if (at < 0) return g;
            const room = Math.max(0, MAX_PAGES_PER_SCAN - g.pages.length);
            const extras = blobs.slice(1, 1 + room).map((b, i): ScanPage => {
              const id = newId();
              extraIds.push(id);
              sourcesRef.current.set(id, b);
              return {
                id,
                fileName: `${g.pages[at].fileName} (${i + 2})`,
                mode: 'image',
                previewUrl: previewFor(b),
                status: 'uploading',
              };
            });
            const pages = [...g.pages];
            pages[at] = {
              ...pages[at],
              mode: 'image',
              previewUrl: pages[at].previewUrl ?? previewFor(blobs[0]),
            };
            pages.splice(at + 1, 0, ...extras);
            return { ...g, scanId: extras.length ? newId() : g.scanId, pages };
          }),
        );
        // Extra pages register their own promises before this one resolves,
        // so a scan waiting on this page also waits for them.
        await Promise.all([uploadPage(pageId), ...extraIds.map((id) => uploadPage(id))]);
      })();
      prepRef.current.set(pageId, work);
      return work;
    },
    [setGroups, updatePage, uploadPage],
  );

  // ── Staging API ─────────────────────────────────────────────────────

  /**
   * Stage files. With `groupId` they become more pages of that flyer (front,
   * back, inside); otherwise each file starts its own flyer. Reading and
   * uploading start at once, so the scan itself only has to analyze.
   */
  const addFiles = useCallback(
    (files: File[], target: { groupId?: string } = {}): AddFilesResult => {
      const valid: File[] = [];
      for (const f of files) {
        const ve = validateFile(f, isAcceptedFile);
        if (ve) {
          logUploadError(ve, { phase: 'validate', file: f.name });
          continue;
        }
        valid.push(f);
      }
      if (valid.length === 0) return { added: 0, overflow: 0 };

      const makePage = (f: File): ScanPage => {
        const id = newId();
        sourcesRef.current.set(id, f);
        return {
          id,
          fileName: f.name,
          mode: 'pending',
          previewUrl: previewFor(f),
          status: 'preparing',
        };
      };

      const toPrepare: { groupId: string; pageId: string }[] = [];
      let overflow = 0;

      setGroups((prev) => {
        const existing = target.groupId ? prev.find((g) => g.id === target.groupId) : undefined;
        if (existing) {
          const room = Math.max(0, MAX_PAGES_PER_SCAN - existing.pages.length);
          const accepted = valid.slice(0, room);
          overflow = valid.length - accepted.length;
          const pages = accepted.map(makePage);
          pages.forEach((p) => toPrepare.push({ groupId: existing.id, pageId: p.id }));
          return prev.map((g) =>
            g.id === existing.id ? { ...g, scanId: newId(), pages: [...g.pages, ...pages] } : g,
          );
        }
        const created = valid.map((f) => {
          const page = makePage(f);
          const group: ScanGroup = { id: newId(), scanId: newId(), pages: [page] };
          toPrepare.push({ groupId: group.id, pageId: page.id });
          return group;
        });
        return [...prev, ...created];
      });

      setError(null);
      setScanState((s) => (s === 'idle' || s === 'error' ? 'staging' : s));
      for (const { groupId, pageId } of toPrepare) void preparePage(groupId, pageId);
      return { added: toPrepare.length, overflow };
    },
    [preparePage, setGroups],
  );

  const removePage = useCallback(
    (pageId: string) => {
      let removed: ScanPage | undefined;
      setGroups((prev) =>
        prev
          .map((g) => {
            const page = g.pages.find((p) => p.id === pageId);
            if (!page) return g;
            removed = page;
            return { ...g, scanId: newId(), pages: g.pages.filter((p) => p.id !== pageId) };
          })
          .filter((g) => g.pages.length > 0),
      );
      if (!removed) return;
      revoke(removed.previewUrl);
      sourcesRef.current.delete(pageId);
      prepRef.current.delete(pageId);
      // Best effort: the uploader owns the image, so it may delete it.
      if (removed.imageUrl) void deletePublicImage(removed.imageUrl).catch(() => {});
      if (groupsRef.current.length === 0) {
        setScanState('idle');
        if (persist && user) void clearScanSession(user.id, persist);
      }
    },
    [persist, setGroups, user],
  );

  const retryPage = useCallback(
    (pageId: string) => {
      const group = groupsRef.current.find((g) => g.pages.some((p) => p.id === pageId));
      const page = group?.pages.find((p) => p.id === pageId);
      if (!group || !page || page.status !== 'failed') return;
      if (page.mode === 'image') void uploadPage(pageId);
      else void preparePage(group.id, pageId);
    },
    [preparePage, uploadPage],
  );

  /** Read every staged page as ONE flyer (front + back, several pages). */
  const mergeGroups = useCallback(() => {
    setGroups((prev) => {
      const pages = prev.flatMap((g) => g.pages);
      if (prev.length < 2 || pages.length > MAX_PAGES_PER_SCAN) return prev;
      return [{ id: prev[0].id, scanId: newId(), pages }];
    });
  }, [setGroups]);

  /** Undo a merge: every page of the flyer becomes its own flyer again. */
  const splitGroup = useCallback(
    (groupId: string) => {
      setGroups((prev) =>
        prev.flatMap((g) =>
          g.id !== groupId || g.pages.length < 2
            ? [g]
            : g.pages.map((p, i) => ({
                id: i === 0 ? g.id : newId(),
                scanId: newId(),
                pages: [p],
              })),
        ),
      );
    },
    [setGroups],
  );

  // ── Analyze ─────────────────────────────────────────────────────────

  const analyze = useCallback(
    (body: AnalyzeBody) =>
      resilient(async (signal) => {
        const { data, error: fnError } = await supabase.functions.invoke('analyze-flyer', {
          body,
          signal,
        });
        if (fnError) throw await enrichFnError(fnError);
        if (data?.error) throw new Error(data.error);
        return data;
      }, ANALYZE_TIMEOUT_MS),
    [resilient],
  );

  /** Scan every staged flyer. Uploads still running are awaited, not restarted. */
  const scanStaged = useCallback(async () => {
    if (scanningRef.current) return;
    const staged = groupsRef.current.filter((g) => g.pages.length > 0);
    if (!user || staged.length === 0) return;
    scanningRef.current = true;
    const signal = cancelRef.current.signal;

    setError(null);
    setResults([]);
    setFailedGroups(0);
    setTotalFiles(staged.length);
    setCurrentFileIndex(0);
    setGroupProgress(Object.fromEntries(staged.map((g) => [g.id, 'queued' as const])));
    setScanState('uploading');

    const setProgress = (id: string, p: GroupProgress) =>
      setGroupProgress((prev) => ({ ...prev, [id]: p }));
    let done = 0;

    try {
      const outcomes = await mapWithConcurrency(staged, ANALYZE_CONCURRENCY, async (g) => {
        setProgress(g.id, 'uploading');
        // Pages may still be uploading (or a PDF still adding pages): wait for
        // them, re-reading the group until nothing new is pending.
        for (let round = 0; round < 10; round++) {
          if (signal.aborted) throw new CancelledError();
          const current = groupsRef.current.find((x) => x.id === g.id) ?? g;
          const pending: Promise<void>[] = [];
          for (const p of current.pages) {
            if (isSettled(p)) continue;
            const work = prepRef.current.get(p.id);
            if (work) pending.push(work);
            else
              updatePage(p.id, {
                status: 'failed',
                error: makeUploadError('UPLOAD_FAILED', 'page has no upload'),
              });
          }
          if (pending.length === 0) break;
          await Promise.all(pending);
        }
        if (signal.aborted) throw new CancelledError();

        const group = groupsRef.current.find((x) => x.id === g.id) ?? g;
        const readyPages = group.pages.filter((p) => p.status === 'ready');
        const imageUrls = readyPages
          .filter((p) => p.mode === 'image' && p.imageUrl)
          .map((p) => p.imageUrl as string);
        const text = readyPages
          .filter((p) => p.mode === 'text' && p.text)
          .map((p) => p.text as string)
          .join('\n\n');

        if (imageUrls.length === 0 && !text) {
          setProgress(g.id, 'failed');
          const firstError = group.pages.find((p) => p.error)?.error;
          return { error: firstError ?? makeUploadError('UPLOAD_FAILED', 'no ready pages') };
        }

        setProgress(g.id, 'analyzing');
        setScanState('analyzing');
        try {
          const data = await analyze({
            ...(imageUrls.length ? { image_urls: imageUrls } : {}),
            ...(text ? { text } : {}),
            client_scan_id: group.scanId,
            pages_belong_together: readyPages.length > 1,
          });
          setProgress(g.id, 'done');
          const result: FlyerScanResult = {
            scan_id: data.scan_id ?? null,
            items: data.items || [],
            raw_text: data.raw_text || '',
            language: data.language || 'en',
            processing_time_ms: data.processing_time_ms,
            source_file: readyPages.map((p) => p.fileName).join(' + '),
            image_url: imageUrls[0] ?? null,
            page_count: readyPages.length,
          };
          return { result };
        } catch (err) {
          if (err instanceof CancelledError || signal.aborted) throw new CancelledError();
          const ue = toUploadError(err, { phase: 'analyze' });
          logUploadError(ue, { phase: 'analyze', groupId: g.id });
          setProgress(g.id, 'failed');
          return { error: ue };
        } finally {
          done++;
          setCurrentFileIndex(done);
        }
      });

      if (signal.aborted) return;
      const got = outcomes.flatMap((o) => ('result' in o && o.result ? [o.result] : []));
      const errors = outcomes.flatMap((o) => ('error' in o && o.error ? [o.error] : []));
      const withItems = got.filter((r) => r.items.length > 0);

      if (withItems.length === 0) {
        const rateLimited = errors.find((e) => e.code === 'RATE_LIMITED');
        setError(rateLimited ?? errors[0] ?? makeUploadError('EXTRACTION_EMPTY', 'no items found'));
        setScanState('error');
        return;
      }
      setFailedGroups(errors.length + (got.length - withItems.length));
      setResults(withItems);
      setScanState('results');
    } catch (err) {
      if (err instanceof CancelledError || signal.aborted) return;
      const ue = toUploadError(err, { phase: 'analyze' });
      logUploadError(ue, { phase: 'scan' });
      setError(ue);
      setScanState('error');
    } finally {
      scanningRef.current = false;
    }
  }, [analyze, updatePage, user]);

  /** Stage files as separate flyers and scan them straight away (share target). */
  const startScan = useCallback(
    async (files: File[]) => {
      if (!user) {
        // Sign-in is handled upstream via AuthGate; surface generic failure copy here.
        setError(makeUploadError('UPLOAD_FAILED', 'sign in required'));
        setScanState('error');
        return;
      }
      if (files.length === 0) {
        setError(makeUploadError('UNSUPPORTED_TYPE', 'no files selected'));
        setScanState('error');
        return;
      }
      // Validate the whole batch before reading anything.
      for (const f of files) {
        const ve = validateFile(f, isAcceptedFile);
        if (ve) {
          logUploadError(ve, { phase: 'validate', file: f.name });
          setError(ve);
          setScanState('error');
          return;
        }
      }
      addFiles(files);
      await scanStaged();
    },
    [addFiles, scanStaged, user],
  );

  /** Scan a pasted web link: the edge function fetches the page and extracts from its text. */
  const startUrlScan = useCallback(
    async (rawUrl: string) => {
      if (!user) {
        setError(makeUploadError('UPLOAD_FAILED', 'sign in required'));
        setScanState('error');
        return;
      }
      const normalized = normalizeAndValidateUrl(rawUrl);
      if (!normalized.ok) {
        setError(makeUploadError('UNSUPPORTED_TYPE', 'enter a valid link'));
        setScanState('error');
        return;
      }
      const previous = lastUrlRef.current;
      const scanId = previous?.url === normalized.value ? previous.scanId : newId();
      lastUrlRef.current = { url: normalized.value, scanId };
      const signal = cancelRef.current.signal;

      setError(null);
      setResults([]);
      setFailedGroups(0);
      setTotalFiles(1);
      setCurrentFileIndex(0);

      try {
        setScanState('analyzing');
        const data = await analyze({ page_url: normalized.value, client_scan_id: scanId });
        const scanResult: FlyerScanResult = {
          scan_id: data.scan_id ?? null,
          items: data.items || [],
          raw_text: data.raw_text || '',
          language: data.language || 'en',
          processing_time_ms: data.processing_time_ms,
          source_file: normalized.value,
          image_url: data.image_url ?? null,
        };
        if (signal.aborted) return;
        if (scanResult.items.length === 0) {
          setError(makeUploadError('EXTRACTION_EMPTY', 'no results'));
          setScanState('error');
          return;
        }
        setResults([scanResult]);
        setScanState('results');
      } catch (err: unknown) {
        if (err instanceof CancelledError || signal.aborted) return;
        const ue = toUploadError(err, { phase: 'analyze' });
        logUploadError(ue, { source: 'url', url: normalized.value });
        setError(ue);
        setScanState('error');
      }
    },
    [analyze, user],
  );

  const reset = useCallback(() => {
    cancelRef.current.abort();
    cancelRef.current = new AbortController();
    for (const g of groupsRef.current) for (const p of g.pages) revoke(p.previewUrl);
    groupsRef.current = [];
    sourcesRef.current.clear();
    prepRef.current.clear();
    lastUrlRef.current = null;
    scanningRef.current = false;
    setGroupsState([]);
    setGroupProgress({});
    setFailedGroups(0);
    setRestored(false);
    setScanState('idle');
    setResults([]);
    setError(null);
    setCurrentFileIndex(0);
    setTotalFiles(0);
    if (persist && user) void clearScanSession(user.id, persist);
  }, [persist, user]);

  /** Retry after an error: re-scan the staged flyers or the last link. Finished
   *  flyers come back from the server's stored result, at no extra scan cost. */
  const retry = useCallback(() => {
    if (groupsRef.current.length > 0) {
      for (const g of groupsRef.current) {
        for (const p of g.pages) if (p.status === 'failed') retryPage(p.id);
      }
      void scanStaged();
      return;
    }
    if (lastUrlRef.current) {
      void startUrlScan(lastUrlRef.current.url);
      return;
    }
    reset();
  }, [reset, retryPage, scanStaged, startUrlScan]);

  /** Back from an error to the staged pages, to remove or add some. */
  const backToStaging = useCallback(() => {
    if (groupsRef.current.length === 0) return reset();
    setError(null);
    setScanState('staging');
  }, [reset]);

  // Unmount: release previews and stop background work.
  useEffect(() => {
    const cancel = cancelRef;
    const groupsAtUnmount = groupsRef;
    return () => {
      cancel.current.abort();
      for (const g of groupsAtUnmount.current) for (const p of g.pages) revoke(p.previewUrl);
    };
  }, []);

  // ── Persistence: restore once, then save on every change ────────────

  useEffect(() => {
    if (!persist || !user || hydratedRef.current) return;
    let cancelled = false;
    void loadScanSession<FlyerScanResult>(user.id, persist).then((session) => {
      if (cancelled) return;
      hydratedRef.current = true;
      if (!session || groupsRef.current.length > 0) return;
      const toUpload: string[] = [];
      const toRead: { groupId: string; pageId: string }[] = [];
      const restoredGroups: ScanGroup[] = session.groups.map((g) => ({
        id: g.id,
        scanId: g.scanId,
        pages: g.pages.map((p): ScanPage => {
          if (p.blob) sourcesRef.current.set(p.id, p.blob);
          const ready = (p.mode === 'image' && !!p.imageUrl) || (p.mode === 'text' && !!p.text);
          if (!ready && p.blob) {
            // An image page holds its resized JPEG; anything else is re-read.
            if (p.mode === 'image') toUpload.push(p.id);
            else toRead.push({ groupId: g.id, pageId: p.id });
          }
          return {
            id: p.id,
            fileName: p.fileName,
            mode: p.mode,
            previewUrl: p.blob ? previewFor(p.blob) : (p.imageUrl ?? null),
            status: ready
              ? 'ready'
              : !p.blob
                ? 'failed'
                : p.mode === 'image'
                  ? 'uploading'
                  : 'preparing',
            imageUrl: p.imageUrl,
            text: p.text,
            error: ready || p.blob ? undefined : makeUploadError('UPLOAD_FAILED', 'lost on reload'),
          };
        }),
      }));
      if (restoredGroups.length === 0 && session.results.length === 0) return;
      groupsRef.current = restoredGroups;
      setGroupsState(restoredGroups);
      setRestored(true);
      for (const id of toUpload) void uploadPage(id);
      for (const { groupId, pageId } of toRead) void preparePage(groupId, pageId);
      if (session.phase === 'results' && session.results.length > 0) {
        setResults(session.results);
        setScanState('results');
      } else if (session.phase === 'scanning' && restoredGroups.length > 0) {
        // The scan was running when the tab was discarded: carry on. Flyers the
        // server already finished come back from its stored result.
        void scanStaged();
      } else {
        setScanState('staging');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [persist, preparePage, scanStaged, uploadPage, user]);

  useEffect(() => {
    if (!persist || !user || !hydratedRef.current) return;
    const timer = setTimeout(() => {
      const phase =
        scanState === 'results'
          ? 'results'
          : scanState === 'uploading' || scanState === 'analyzing'
            ? 'scanning'
            : 'staging';
      if (groups.length === 0 && results.length === 0) {
        void clearScanSession(user.id, persist);
        return;
      }
      void saveScanSession<FlyerScanResult>(
        {
          userId: user.id,
          phase,
          results: phase === 'results' ? results : [],
          groups: groups.map((g) => ({
            id: g.id,
            scanId: g.scanId,
            pages: g.pages.map((p) => ({
              id: p.id,
              fileName: p.fileName,
              mode: p.mode,
              imageUrl: p.imageUrl,
              text: p.text,
              // Image bytes stay for the preview (and a re-upload); a document's
              // only until its text has been read.
              blob:
                p.mode === 'text' && p.status === 'ready'
                  ? undefined
                  : sourcesRef.current.get(p.id),
            })),
          })),
        },
        persist,
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [groups, persist, results, scanState, user]);

  /** Build a community_submissions-ready row for one scanned item. */
  const buildRow = useCallback(
    (resultIdx: number, itemIdx: number, opts: BuildRowOpts = {}): BuiltSubmission => {
      const result = results[resultIdx];
      const item = result?.items[itemIdx];
      if (!item)
        return {
          content_type: 'event',
          data: {},
          submission_intent: 'create',
          proposed_link_id: null,
          proposed_link_table: null,
        };
      return buildSubmissionRow(item, { imageUrl: result.image_url, ...opts });
    },
    [results],
  );

  /** Batch-insert selected items as community_submissions (one DB round-trip). */
  const submitBatch = useCallback(
    async (
      rows: BuiltSubmission[],
    ): Promise<{
      inserted: number;
      enriched: number;
      rows: { id: string; content_type: string; title: string }[];
    }> => {
      if (!user) throw new Error('sign in required');
      if (rows.length === 0) return { inserted: 0, enriched: 0, rows: [] };
      const payload = rows.map((r) => ({
        content_type: r.content_type,
        data: r.data,
        submitted_by: user.id,
        submission_intent: r.submission_intent,
        proposed_link_id: r.proposed_link_id,
        proposed_link_table: r.proposed_link_table,
        platform: 'flyer',
        sub_source_type: 'upload',
      }));
      // `as 'venues'` mirrors useSubmission — community_submissions isn't in the
      // generated table types yet.
      const { data, error } = await supabase
        .from('community_submissions' as 'venues')
        .insert(payload as never)
        .select('id, content_type, data');
      // PostgREST returns its error as a plain object, not an Error, so a
      // caller testing `instanceof Error` would show a generic "try again"
      // and the real reason (a rejected URL, a policy, a trigger) is lost.
      if (error) throw new Error(submissionErrorMessage(error));
      const insertedRows = (
        (data ?? []) as unknown as {
          id: string;
          content_type: string;
          data: Record<string, unknown> | null;
        }[]
      ).map((r) => ({
        id: r.id,
        content_type: r.content_type,
        title: ((r.data?.title ?? r.data?.name) as string | undefined) ?? r.content_type,
      }));
      return {
        inserted: rows.length,
        enriched: rows.filter((r) => r.submission_intent === 'enrich').length,
        rows: insertedRows,
      };
    },
    [user],
  );

  /** Get the total number of items across all results */
  const totalItems = results.reduce((sum, r) => sum + r.items.length, 0);

  return {
    scanState,
    results,
    totalItems,
    error,
    currentFileIndex,
    totalFiles,
    groups,
    groupProgress,
    failedGroups,
    connection,
    restored,
    addFiles,
    removePage,
    retryPage,
    mergeGroups,
    splitGroup,
    scanStaged,
    startScan,
    startUrlScan,
    retry,
    backToStaging,
    reset,
    buildRow,
    submitBatch,
  };
}

// ── Pure row builder (exported for testing) ───────────────────────────

export interface BuildRowOpts {
  imageUrl?: string | null;
  /** Existing venue candidate to attach an event/venue/hotel to. */
  selectedVenueId?: string;
  /** Tag slugs the user kept; defaults to the preselected suggestions. */
  selectedTagSlugs?: string[];
  /** Link this submission as an enrichment of an existing entity. */
  enrich?: { id: string; table: string } | null;
  /** Inline field edits, applied last over the mapped data. */
  edits?: Record<string, unknown>;
  /** Override the detected type (the UI lets users re-classify an item). */
  typeOverride?: DetectedType;
}

/**
 * When a user re-classifies an item, the model filled the other type's field
 * block: a "product" carries `title`/`brand`/`url`, a venue or organization
 * reads `name`/`website`. These are the keys tried, in order, for a field the
 * chosen type reads but the scanned item does not have.
 */
const RETYPE_FIELD_ALIASES: Record<string, string[]> = {
  name: ['brand', 'title', 'venue_name', 'organizer_name', 'source_name'],
  title: ['name'],
  website: ['url', 'booking_url', 'ticket_url'],
  url: ['website'],
  description: ['summary'],
  summary: ['description'],
};

/** A field's extracted entry, following RETYPE_FIELD_ALIASES when `retyped`. */
export function scanField(
  item: FlyerScanItem,
  key: string,
  retyped: boolean,
): ExtractedField | undefined {
  const own = item.fields[key];
  if (own && own.value !== null && own.value !== undefined && own.value !== '') return own;
  if (!retyped) return own;
  for (const alias of RETYPE_FIELD_ALIASES[key] ?? []) {
    const f = item.fields[alias];
    if (f && f.value !== null && f.value !== undefined && f.value !== '') return f;
  }
  return own;
}

const toNum = (v: unknown) =>
  typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));

/**
 * Map a scanned item + user choices into a `community_submissions` row.
 * `data` is shaped like the manual form values so the pipeline normalizes
 * both paths identically.
 */
export function buildSubmissionRow(item: FlyerScanItem, opts: BuildRowOpts = {}): BuiltSubmission {
  const { matches } = item;
  const { selectedVenueId, imageUrl, enrich, edits } = opts;
  const type = opts.typeOverride ?? item.detected_type;
  const retyped = type !== item.detected_type;
  const getVal = (key: string, minConfidence = 0.1) => {
    const f = scanField(item, key, retyped);
    return f && f.confidence >= minConfidence ? f.value : undefined;
  };
  const data: Record<string, unknown> = {};
  const isVenueLike = type === 'venue' || type === 'hotel';

  // Attach to a selected existing venue (events/venues/hotels).
  if (selectedVenueId) {
    const venue = matches.venue_candidates.find((v) => v.id === selectedVenueId);
    if (venue) {
      if (type === 'event') {
        data.venue_name = venue.name;
        // The commit step links the event to this venue and takes its city and
        // country from it; without the id only the address reached the event.
        data.venue_id = venue.id;
      } else data.name = venue.name;
      data.address = venue.address;
      data.city = venue.city;
      if (venue.city_id) data.city_id = venue.city_id;
      if (venue.country_id) data.country_id = venue.country_id;
      if (venue.latitude) data.latitude = venue.latitude;
      if (venue.longitude) data.longitude = venue.longitude;
    }
  }

  if (type === 'event') {
    if (getVal('title')) data.title = getVal('title');
    if (getVal('description')) data.description = getVal('description');
    if (getVal('event_type')) data.event_type = getVal('event_type');
    if (getVal('start_date')) data.start_date = getVal('start_date');
    if (getVal('end_date')) data.end_date = getVal('end_date');
    if (!selectedVenueId && getVal('venue_name')) data.venue_name = getVal('venue_name');
    if (!selectedVenueId && getVal('address')) data.address = getVal('address');
    if (!selectedVenueId && getVal('city')) data.city = getVal('city');
    if (!selectedVenueId && getVal('country')) data.country = getVal('country');
    if (getVal('organizer_name')) data.organizer_name = getVal('organizer_name');
    if (getVal('organizer_contact')) data.organizer_contact = getVal('organizer_contact');
    const ticket = safeScannedUrl(getVal('ticket_url'));
    if (ticket) data.ticket_url = ticket;
    const site = safeScannedUrl(getVal('website'));
    if (site) data.website = site;
    if (getVal('is_free') !== undefined) data.is_free = getVal('is_free');

    const presale = getVal('price_presale');
    const door = getVal('price_box_office');
    const primary = presale || door;
    if (primary) {
      const n = toNum(primary);
      if (!isNaN(n) && n > 0 && n < 10000) data.price_min = n;
    }
    if (presale && door) {
      const p = toNum(presale);
      const d = toNum(door);
      if (!isNaN(p) && !isNaN(d)) {
        data.price_min = Math.min(p, d);
        data.price_max = Math.max(p, d);
      }
    }
    if (presale || door) {
      const parts: string[] = [];
      if (presale && !isNaN(toNum(presale))) parts.push(`Vorverkauf €${toNum(presale)}`);
      if (door && !isNaN(toNum(door))) parts.push(`Abendkasse €${toNum(door)}`);
      if (parts.length) {
        const note = parts.join(' / ');
        const existing = (data.description as string | undefined) ?? '';
        if (!existing.includes(note)) data.description = existing ? `${existing}\n\n${note}` : note;
      }
    }
    if (getVal('age_restriction')) data.age_restriction = getVal('age_restriction');
  } else if (isVenueLike) {
    if (!selectedVenueId && getVal('name')) data.name = getVal('name');
    if (getVal('description')) data.description = getVal('description');
    if (type === 'hotel') data.category = 'hotel';
    else if (getVal('category')) data.category = getVal('category');
    if (!selectedVenueId && getVal('address')) data.address = getVal('address');
    if (!selectedVenueId && getVal('city')) data.city = getVal('city');
    if (!selectedVenueId && getVal('country')) data.country = getVal('country');
    if (getVal('postal_code')) data.postal_code = getVal('postal_code');
    if (getVal('phone')) data.phone = getVal('phone');
    if (getVal('email')) data.email = getVal('email');
    const site = safeScannedUrl(getVal('website')) ?? safeScannedUrl(getVal('booking_url'));
    if (site) data.website = site;
    if (getVal('instagram')) data.instagram = getVal('instagram');
    if (type === 'hotel') {
      if (getVal('amenities')) data.amenities = getVal('amenities');
      if (getVal('star_rating') !== undefined) data.star_rating = getVal('star_rating');
    }
  } else if (type === 'organization') {
    if (getVal('name')) data.name = getVal('name');
    if (getVal('description')) data.description = getVal('description');
    if (getVal('city')) data.city = getVal('city');
    if (getVal('country')) data.country = getVal('country');
    if (getVal('email')) data.email = getVal('email');
    if (getVal('phone')) data.phone = getVal('phone');
    if (getVal('instagram')) data.instagram = getVal('instagram');
    const site = safeScannedUrl(getVal('website'));
    if (site) data.website = site;
  } else if (type === 'news') {
    if (getVal('title')) data.title = getVal('title');
    if (getVal('summary')) data.summary = getVal('summary');
    if (getVal('author')) data.author = getVal('author');
    if (getVal('published_at')) data.published_at = getVal('published_at');
    if (getVal('source_name')) data.source_name = getVal('source_name');
    const url = safeScannedUrl(getVal('url'));
    if (url) data.url = url;
  } else if (type === 'marketplace') {
    if (getVal('title')) data.title = getVal('title');
    if (getVal('description')) data.description = getVal('description');
    if (getVal('brand')) data.business_name = getVal('brand');
    if (getVal('price') !== undefined) {
      const n = toNum(getVal('price'));
      if (!isNaN(n) && n > 0) data.price = n;
    }
    if (getVal('currency')) data.currency = getVal('currency');
    const url = safeScannedUrl(getVal('url'));
    if (url) data.website = url;
  }

  // Matched city/country IDs (unless they came from a selected venue).
  if (!selectedVenueId) {
    if (matches.city?.id) data.city_id = matches.city.id;
    if (matches.country?.id) data.country_id = matches.country.id;
    // pipeline-validate reads the city TEXT, not city_id: an event whose city
    // was matched but never extracted as text (a hint_city scan) was rejected
    // as having no location. Write the matched name when nothing else did.
    const typed = typeof data.city === 'string' ? data.city.trim() : '';
    if (!typed && matches.city?.name && (type === 'event' || isVenueLike)) {
      data.city = matches.city.name;
    }
  }

  // Tags: explicit selection, else the preselected suggestions.
  const tagSlugs =
    opts.selectedTagSlugs ??
    (item.tag_suggestions ?? []).filter((t) => t.preselected).map((t) => t.slug);
  if (tagSlugs.length > 0) data.tags = tagSlugs;

  // Images: item-level extracted image + the scan/OG image.
  const images = [getVal('image'), imageUrl]
    .map((v) => safeScannedUrl(v))
    .filter((v): v is string => !!v);
  if (images.length > 0) data.images = [...new Set(images)];

  if (edits) Object.assign(data, edits);

  return {
    content_type: CONTENT_TYPE_BY_DETECTED[type],
    data,
    submission_intent: enrich ? 'enrich' : 'create',
    proposed_link_id: enrich?.id ?? null,
    proposed_link_table: enrich?.table ?? null,
  };
}
