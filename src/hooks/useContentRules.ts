import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

/** A SQL rule that changes content and runs behind the volume alarm (99991798320443). */
export interface ContentRule {
  slug: string;
  mode: 'live' | 'preview' | 'halted';
  halted_at: string | null;
  max_per_day: number | null;
  allowed_until: string | null;
  preview_requested_at: string | null;
  learning: boolean;
  day_limit: number;
  day_total: number;
}

export interface ContentRuleRun {
  id: number;
  kind: 'preview' | 'halted' | 'failed';
  started_at: string;
  records: number;
  day_total: number | null;
  day_limit: number | null;
  fields: Record<string, number>;
  sample:
    | {
        source_table: string;
        source_id: string;
        op: string;
        label: string | null;
        changes: Record<string, { from: string | null; to: string | null }> | null;
      }[]
    | null;
  error: string | null;
}

export type ContentRuleAction = 'test' | 'preview' | 'live' | 'limit';

export function useContentRules(enabled: boolean) {
  return useQuery({
    queryKey: ['content-rules'],
    enabled,
    // A requested test run starts within a minute.
    refetchInterval: (q) => (q.state.data?.some((r) => r.preview_requested_at) ? 10_000 : 60_000),
    queryFn: async () => {
      const { data, error } = await untypedRpc<ContentRule[]>('admin_content_rules');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export function useContentRuleRuns(rule: ContentRule | undefined) {
  return useQuery({
    // The key changes when the test run has been picked up, so its result is loaded.
    queryKey: ['content-rule-runs', rule?.slug, rule?.preview_requested_at, rule?.mode],
    enabled: !!rule,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await untypedRpc<ContentRuleRun[]>('admin_content_rule_runs', {
        p_slug: rule!.slug,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export function useSetContentRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      slug: string;
      action: ContentRuleAction;
      maxPerDay?: number | null;
    }) => {
      const { error } = await untypedRpc('admin_content_rule_set', {
        p_slug: v.slug,
        p_action: v.action,
        p_max_per_day: v.maxPerDay ?? null,
      });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['content-rules'] }),
  });
}
