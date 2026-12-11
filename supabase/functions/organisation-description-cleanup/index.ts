import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts';
import { cleanOrganisationDescription, organisationDescriptionIssues, validateOrganisationDescriptionEdit, ORGANISATION_DESCRIPTION_PROMPT, ORGANISATION_DESCRIPTION_VERIFY_PROMPT, ORGANISATION_DESCRIPTION_VERSION, organisationDescriptionProtectedFacts } from '../_shared/organisation-description.ts';
import { chatCompletion } from '../_shared/openai-client.ts';
import { CF_MODEL_STRONG } from '../_shared/cf-model-map.ts';
import { consumeLlmBudget } from '../_shared/llm-budget.ts';
import { extractJsonCandidates } from '../_shared/json-extract.ts';
import { withErrorReporting } from '../_shared/report-api-error.ts';

function parse(content: string): Record<string, unknown> {
  for (const candidate of extractJsonCandidates(content)) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch { /* next candidate */ }
  }
  return {};
}

Deno.serve(withErrorReporting('organisation-description-cleanup', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req);
  if (req.method !== 'POST') return errorResponse('POST required', 405, req);
  const db = getServiceClient();
  const auth = await requireInternalOrAdmin(req, db);
  if (auth instanceof Response) return auth;
  try {
    const body = await req.json().catch(() => ({}));
    const stage = body.stage === 'editorial' ? 'editorial' : 'pending';
    const limit = Math.max(1, Math.min(stage === 'editorial' ? 20 : 100, Number(body.batch_size) || 100));
    const dry = body.dry_run === true;
    // Preview is read-only, including editorial previews: no claims or model calls.
    const read = await db.rpc(dry ? 'preview_organisation_description_jobs' : 'claim_organisation_description_jobs', { p_stage: stage, p_limit: limit });
    if (read.error) throw new Error(read.error.message);
    const patches = [], samples = [];
    let changed = 0, review = 0, failed = 0, reused = 0, deferred = 0, modelEdits = 0;
    for (const item of read.data ?? []) {
      let description = cleanOrganisationDescription(item.description ?? '', item.name);
      let issues = organisationDescriptionIssues(description, item.content_language, item.name);
      let state = issues.includes('markup_residue') || issues.includes('placeholder_description') ? 'review' : issues.length ? 'editorial' : 'done';
      const retry = async (issue: string) => {
        const result = await db.rpc('retry_organisation_description_job', { p_table: item.entity_table, p_id: item.id, p_field: item.source_field, p_lease: item.lease, p_issue: issue });
        if (result.error) throw new Error(result.error.message);
      };
      if (!description && item.description) {
        description = item.description;
        issues = ['empty_after_cleanup'];
        state = 'review';
      }
      let language: string | undefined;
      if (stage === 'editorial' && !dry && state === 'editorial') {
        try {
          const source = description;
          const cacheArgs = { p_name: item.name, p_field: item.source_field, p_source: source, p_version: ORGANISATION_DESCRIPTION_VERSION, organisationDescriptionProtectedFacts };
          const cached = await db.rpc('organisation_description_cached_edit', cacheArgs);
          if (cached.error) throw new Error(cached.error.message);
          if (typeof cached.data === 'string' && !validateOrganisationDescriptionEdit(source, { description: cached.data, language: 'en', review: false }, item.name).length) {
            description = cached.data; language = 'en'; state = 'done'; issues = []; reused++;
          } else if (modelEdits >= 1) {
            await retry('batch_yield'); deferred++; continue;
          } else if (source.length > 16000) {
            issues = ['oversized_source']; state = 'review';
          } else {
            modelEdits++;
            const budget = await consumeLlmBudget(db, 'organisation-description-cleanup', 2);
            if (budget.degraded) throw new Error('budget_unavailable');
            if (!budget.allowed) throw new Error('budget_exhausted');
            const result = await chatCompletion(db, {
              model: CF_MODEL_STRONG, callerFn: 'organisation-description-cleanup', contextKey: item.id,
              messages: [{ role: 'system', content: ORGANISATION_DESCRIPTION_PROMPT }, { role: 'user', content: JSON.stringify({ name: item.name, field: item.source_field, description: source, ...organisationDescriptionProtectedFacts(source) }) }],
              temperature: 0, max_tokens: 3500, response_format: { type: 'json_object' }, waitMs: 0, deadlineAt: Date.now() + 25000,
            });
            const parsed = parse(result.content);
            if (typeof parsed.description === 'string') parsed.description = cleanOrganisationDescription(parsed.description, item.name);
            issues = validateOrganisationDescriptionEdit(source, parsed, item.name);
            state = 'review';
            if (!issues.length) {
              const candidate = (parsed.description as string).trim();
              const verified = await chatCompletion(db, {
                model: CF_MODEL_STRONG, callerFn: 'organisation-description-cleanup:verify', contextKey: item.id,
                messages: [{ role: 'system', content: ORGANISATION_DESCRIPTION_VERIFY_PROMPT }, { role: 'user', content: JSON.stringify({ name: item.name, field: item.source_field, source, edit: candidate }) }],
                temperature: 0, max_tokens: 200, response_format: { type: 'json_object' }, waitMs: 0, deadlineAt: Date.now() + 20000,
              });
              const verdict = parse(verified.content);
              if (verdict.faithful === true && verdict.english === true && verdict.practical_details_preserved === true) {
                description = candidate; language = 'en'; state = 'done';
                const remembered = await db.rpc('remember_organisation_description_edit', { ...cacheArgs, p_description: candidate });
                if (remembered.error) throw new Error(remembered.error.message);
              } else issues = ['faithfulness_review'];
            }
          }
        } catch (error) {
          await retry((error as Error).message.slice(0, 200)); failed++; continue;
        }
      }
      patches.push({ entity_table: item.entity_table, id: item.id, source_field: item.source_field, lease: item.lease, expected: item.expected, description, state, issues, ...(language ? { language } : {}) });
      if (description !== item.description) {
        changed++;
        if (samples.length < 3) samples.push({ id: item.id, entity_table: item.entity_table, name: item.name, field: item.source_field, before: item.description, after: description });
      }
      if (state === 'review') review++;
    }
    let applied = 0;
    if (!dry) for (let offset = 0; offset < patches.length; offset += 5) {
      const result = await db.rpc('apply_organisation_description_cleanup', { p_patches: patches.slice(offset, offset + 5), p_version: ORGANISATION_DESCRIPTION_VERSION, organisationDescriptionProtectedFacts });
      if (result.error) throw new Error(result.error.message);
      applied += Number(result.data);
    }
    return jsonResponse({ success: true, stage, dry_run: dry, scanned: read.data?.length ?? 0, changed, applied, review, failed, reused, deferred, samples }, 200, req);
  } catch (error) { return errorResponse((error as Error).message, 500, req); }
}));
