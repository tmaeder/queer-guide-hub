import { supabase } from '@/integrations/supabase/client';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type { QualityReviewOutput } from './applyAIResult';

export const qualityLabels = {
  pending: 'Check pending',
  failed: 'Check failed',
  review: 'Needs human review',
  blocked: 'Publication blocked',
  changes_requested: 'Changes requested',
  approved: 'Approved by reviewer',
  passed: 'Quality check passed',
  ready: 'Ready to publish',
};
export const openQualityStates = ['review', 'blocked', 'failed', 'changes_requested', 'ready'];
export const qualityFields =
  'source_table,source_id,version,state,output,checked_at,decided_at,updated_at,record_label,cases';
export interface SavedQuality {
  record_label?: string;
  source_table: string;
  source_id: string;
  version: string;
  state: keyof typeof qualityLabels;
  output: QualityReviewOutput | null;
  checked_at: string | null;
  decided_at: string | null;
  cases?: {
    id: string;
    target?: string | null;
    label: string | null;
    title: string | null;
    reason: string | null;
  }[];
}

export async function loadQuality(table: string, id: string) {
  const read = () =>
    untypedFrom('cms_quality_inbox')
      .select(qualityFields)
      .eq('source_table', table)
      .eq('source_id', id)
      .maybeSingle();
  let response = await read();
  if (!response.error && !response.data) {
    const { error } = await untypedRpc('cms_quality_action', {
      p_table: table,
      p_id: id,
      p_action: 'ensure',
    });
    if (error) throw new Error(error.message);
    response = await read();
  }
  if (response.error || !response.data)
    throw new Error(response.error?.message ?? 'Quality unavailable');
  return response.data as unknown as SavedQuality;
}

export async function runQuality(row: SavedQuality) {
  if (row.output) return { output: row.output, cached: true };
  const { data, error } = await supabase.functions.invoke('cms-ai', {
    body: {
      op: 'quality_review',
      content_type: row.source_table,
      record_id: row.source_id,
      version: row.version,
    },
  });
  if (error || !data?.ok) throw new Error('Check unavailable. Refresh or retry.');
  return data;
}

export async function decideQuality(row: SavedQuality, decision: 'approved' | 'changes_requested') {
  const { error } = await untypedRpc('cms_quality_action', {
    p_table: row.source_table,
    p_id: row.source_id,
    p_action: decision,
    p_version: row.version,
  });
  if (error) throw new Error(error.message);
}

export function qualityEditor(table: string) {
  if (table === 'community_submissions') return 'feedback';
  if (table === 'cms_landmarks') return 'landmarks';
  return table;
}
