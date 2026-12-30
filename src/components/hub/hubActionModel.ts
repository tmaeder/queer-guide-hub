export type HubActionKind = 'commitment' | 'request' | 'inbox' | 'trip' | 'match';

export interface HubAction {
  id: string;
  kind: HubActionKind;
  title: string;
  detail?: string | null;
  href?: string;
  sortAt?: string | null;
}

const PRIORITY: Record<HubActionKind, number> = {
  commitment: 0,
  request: 1,
  inbox: 2,
  trip: 3,
  match: 4,
};

/** Stable, product-defined ordering for the action-first Hub overview. */
export function rankHubActions(actions: HubAction[]): HubAction[] {
  return actions
    .map((action, index) => ({ action, index }))
    .sort((a, b) => {
      const priority = PRIORITY[a.action.kind] - PRIORITY[b.action.kind];
      if (priority !== 0) return priority;
      if (a.action.sortAt && b.action.sortAt) {
        const chronological = a.action.sortAt.localeCompare(b.action.sortAt);
        if (chronological !== 0) return chronological;
      }
      return a.index - b.index;
    })
    .map(({ action }) => action);
}
