import {
  automationHealth,
  classifyDomain,
  classifyStage,
  type AutomationHealth,
  type DomainId,
  type ProcessAutomation,
  type StageId,
} from '@/components/admin/process-map/processMapModel';
import { plainWhat } from '@/components/admin/process-map/describeAutomation';

export interface AutomationRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  enabled: boolean;
  schedule: string | null;
  last_run_at: string | null;
  last_run_status: string | null;
  consecutive_failures: number;
  auto_pause_threshold: number;
  lifecycle_state: string | null;
  trigger: Record<string, unknown> | null;
  conditions: unknown;
  action: Record<string, unknown> | null;
}

export type Item = ProcessAutomation & { row: AutomationRow };

export type StatusFilter = 'all' | 'attention' | 'ok' | 'paused' | 'never';

export const STATUS_OF: Record<AutomationHealth, Exclude<StatusFilter, 'all'>> = {
  failing: 'attention',
  ok: 'ok',
  running: 'ok',
  off: 'paused',
  never: 'never',
};

/** Pure filter, exported for tests. */
export function filterItems(
  items: Item[],
  f: { q: string; status: StatusFilter; area: DomainId | 'all'; step: StageId | 'all' },
): Item[] {
  const q = f.q.trim().toLowerCase();
  return items.filter((a) => {
    if (f.status !== 'all' && STATUS_OF[automationHealth(a)] !== f.status) return false;
    if (f.area !== 'all' && classifyDomain(a) !== f.area) return false;
    if (f.step !== 'all' && classifyStage(a) !== f.step) return false;
    if (!q) return true;
    return [plainWhat(a), a.name, a.slug, a.target ?? '', a.description ?? '']
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
}
