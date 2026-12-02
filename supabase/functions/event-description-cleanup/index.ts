import {
  getServiceClient,
  jsonResponse,
  errorResponse,
  corsResponse,
  requireInternalOrAdmin,
} from '../_shared/supabase-client.ts';
import {
  cleanEventDescription,
  eventDescriptionIssues,
  validateEventDescriptionEdit,
  EVENT_DESCRIPTION_PROMPT,
  EVENT_DESCRIPTION_VERIFY_PROMPT,
  EVENT_DESCRIPTION_VERSION,
} from '../_shared/event-description.ts';
import { chatCompletion } from '../_shared/openai-client.ts';
import { CF_MODEL_STRONG } from '../_shared/cf-model-map.ts';
import { consumeLlmBudget } from '../_shared/llm-budget.ts';
import { extractJsonCandidates } from '../_shared/json-extract.ts';
import { withErrorReporting } from '../_shared/report-api-error.ts';

type DescriptionJob = {
  id: string; title: string; description: string | null; content_language: string | null;
  start_date: string | null; source_repair_evidence?: { case_id: string; lease_token: string };
};

Deno.serve(
  withErrorReporting('event-description-cleanup', async (req) => {
    if (req.method === 'OPTIONS') return corsResponse(req);
    if (req.method !== 'POST') return errorResponse('POST required', 405, req);
    const db = getServiceClient();
    const auth = await requireInternalOrAdmin(req, db);
    if (auth instanceof Response) return auth;
    let repairLeases: { case_id: string; lease_token: string }[] = [];
    try {
      const body = await req.json().catch(() => ({}));
      const stage = body.stage === 'editorial' ? 'editorial' : 'pending';
      const limit = Math.max(
        1,
        Math.min(
          stage === 'editorial' ? 20 : 100,
          Number(body.batch_size) || (stage === 'editorial' ? 20 : 100),
        ),
      );
      // Dry runs must never claim/consume jobs or persist progress.
      const dry = body.dry_run === true;
      let read = dry
        ? await db
            .from('events')
            .select('id,title,description,content_language,start_date')
            .not('description', 'is', null)
            .is('duplicate_of_id', null)
            .eq('status', 'active')
            .order('id')
            .limit(limit)
        : stage === 'editorial' && body.source_repair === true
          ? await db.rpc('claim_event_description_review_repairs', { p_limit: 1 })
          : await db.rpc('claim_event_description_jobs', {
            p_stage: stage,
            p_limit: limit,
            p_active_only: body.active_only === true,
          });
      let sourceRepairUnavailable = false;
      if (read.error && !dry && stage === 'editorial' && body.source_repair === true) {
        console.error('Event recovery claim failed', read.error.message);
        sourceRepairUnavailable = true;
        read = await db.rpc('claim_event_description_jobs', { p_stage: stage, p_limit: limit, p_active_only: body.active_only === true });
      }
      if (read.error) throw new Error(read.error.message);
      if (!dry && stage === 'editorial' && body.source_repair === true) {
        if (!read.data?.length) read = await db.rpc('claim_event_description_jobs', {
          p_stage: stage, p_limit: limit, p_active_only: body.active_only === true,
        });
        if (read.error) throw new Error(read.error.message);
      }
      const items = (read.data ?? []) as DescriptionJob[];
      repairLeases = items.flatMap(item => item.source_repair_evidence ? [item.source_repair_evidence] : []);
      const patches = [];
      const samples = [];
      let changed = 0,
        review = 0,
        failed = 0,
        reused = 0,
        deferred = 0,
        modelEdits = 0;
      for (const item of items) {
        let description = cleanEventDescription(item.description ?? '');
        let issues = eventDescriptionIssues(description, item.title, item.content_language);
        const metadataOnly = item.content_language !== 'en' && description === item.description &&
          eventDescriptionIssues(description, item.title).length === 0;
        let state =
          issues.includes('edition_conflict') || issues.includes('markup_residue')
            ? 'review'
            : issues.length
              ? 'editorial'
              : 'done';
        let language: string | undefined;
        if (!description && item.description) {
          description = item.description;
          issues = ['empty_after_cleanup'];
          state = 'review';
        }
        if (stage === 'editorial' && !dry && state === 'editorial') {
          try {
            const sourceDescription = description;
            const cached = await db.rpc('event_description_cached_edit', {
              p_title: item.title,
              p_source: sourceDescription,
              p_version: EVENT_DESCRIPTION_VERSION,
            });
            if (cached.error) throw new Error(cached.error.message);
            if (
              typeof cached.data === 'string' && (!metadataOnly || cached.data === description) &&
              !validateEventDescriptionEdit(
                sourceDescription,
                {
                  description: cached.data,
                  language: 'en',
                  review: false,
                },
                item.title,
              ).length
            ) {
              description = cached.data;
              language = 'en';
              state = 'done';
              issues = [];
              reused++;
            } else if (modelEdits >= 1) {
              const yielded = await db.rpc('retry_event_description_job', {
                p_id: item.id,
                p_issue: 'batch_yield',
              });
              if (yielded.error) throw new Error(yielded.error.message);
              deferred++;
              continue;
            } else if (description.length > 16000) {
              issues = ['oversized_source'];
              state = 'review';
            } else {
              modelEdits++;
              const budget = await consumeLlmBudget(db, 'event-description-cleanup', metadataOnly ? 1 : 2);
              if (budget.degraded) throw new Error('budget_unavailable');
              if (!budget.allowed) throw new Error('budget_exhausted');
              let parsed: unknown;
              if (metadataOnly) {
                parsed = { description, language: 'en', review: false };
              } else {
                const result = await chatCompletion(db, {
                  model: CF_MODEL_STRONG,
                  callerFn: 'event-description-cleanup',
                  contextKey: item.id,
                  messages: [
                    { role: 'system', content: EVENT_DESCRIPTION_PROMPT },
                    { role: 'user', content: JSON.stringify({ title: item.title, description,
                      required_numeric_tokens: [...new Set(description.match(/\d+(?:[.,:]\d+)*/g) ?? [])],
                      required_contacts: description.match(/https?:\/\/[^\s<>]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? [],
                    }) },
                  ],
                  temperature: 0,
                  max_tokens: 3000,
                  response_format: { type: 'json_object' },
                  waitMs: 0,
                  deadlineAt: Date.now() + 25000,
                });
                for (const candidate of extractJsonCandidates(result.content)) {
                  try {
                    parsed = JSON.parse(candidate);
                    break;
                  } catch {
                    /* try next JSON candidate */
                  }
                }
              }
              issues = validateEventDescriptionEdit(description, parsed, item.title);
              if (!issues.length) {
                const candidate = (parsed as { description: string }).description.trim();
                const verification = await chatCompletion(db, {
                  model: CF_MODEL_STRONG,
                  callerFn: 'event-description-cleanup:verify',
                  contextKey: item.id,
                  messages: [
                    { role: 'system', content: EVENT_DESCRIPTION_VERIFY_PROMPT },
                    {
                      role: 'user',
                      content: JSON.stringify({
                        title: item.title,
                        source: description,
                        edit: candidate,
                      }),
                    },
                  ],
                  temperature: 0,
                  max_tokens: 200,
                  response_format: { type: 'json_object' },
                  waitMs: 0,
                  deadlineAt: Date.now() + 20000,
                });
                let verdict: Record<string, unknown> = {};
                for (const value of extractJsonCandidates(verification.content)) {
                  try {
                    verdict = JSON.parse(value);
                    break;
                  } catch {
                    /* next candidate */
                  }
                }
                if (
                  verdict.faithful === true &&
                  verdict.english === true &&
                  verdict.practical_details_preserved === true
                ) {
                  description = candidate;
                  language = 'en';
                  state = 'done';
                  const remembered = await db.rpc('remember_event_description_edit', {
                    p_title: item.title,
                    p_source: sourceDescription,
                    p_description: candidate,
                    p_version: EVENT_DESCRIPTION_VERSION,
                  });
                  if (remembered.error) throw new Error(remembered.error.message);
                } else {
                  issues = ['faithfulness_review'];
                  state = 'review';
                }
              } else state = 'review';
            }
          } catch (error) {
            const retry = await db.rpc('retry_event_description_job', {
              p_id: item.id,
              p_issue: (error as Error).message.slice(0, 200),
            });
            if (retry.error) throw new Error(retry.error.message, { cause: error });
            failed++;
            continue;
          }
        }
        const expected = {
          title: item.title,
          description: item.description,
          content_language: item.content_language,
          start_date: item.start_date,
        };
        patches.push({
          id: item.id,
          expected,
          description,
          state,
          issues,
          ...(language ? { language } : {}),
        });
        if (description !== item.description) {
          changed++;
          if (samples.length < 3)
            samples.push({
              id: item.id,
              title: item.title,
              before: item.description,
              after: description,
            });
        }
        if (state === 'review') review++;
      }
      let applied = 0;
      if (!dry && patches.length) {
        // Each description write also updates search, revisions and other
        // event triggers. Short transactions avoid contending with imports
        // and hitting PostgREST's statement timeout during a corpus backfill.
        for (let offset = 0; offset < patches.length; offset += 5) {
          const result = await db.rpc('apply_event_description_cleanup', {
            p_patches: patches.slice(offset, offset + 5),
            p_version: EVENT_DESCRIPTION_VERSION,
          });
          if (result.error) throw new Error(result.error.message);
          applied += Number(result.data);
        }
      }
      return jsonResponse(
        {
          success: true,
          stage,
          dry_run: dry,
          scanned: read.data?.length ?? 0,
          changed,
          applied,
          review,
          failed,
          reused,
          deferred,
          source_repair_unavailable: sourceRepairUnavailable,
          samples,
        },
        200,
        req,
      );
    } catch (error) {
      return errorResponse((error as Error).message, 500, req);
    } finally {
      for (const repair of repairLeases) {
        const released = await db.rpc('release_review_source_verification', {
          p_case_id: repair.case_id, p_lease_token: repair.lease_token,
        });
        if (released.error) console.error('Event source lease release failed', released.error.message);
      }
    }
  }),
);
