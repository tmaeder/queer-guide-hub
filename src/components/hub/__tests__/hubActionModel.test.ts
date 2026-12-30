import { describe, expect, it } from 'vitest';
import { rankHubActions, type HubAction } from '../hubActionModel';

describe('rankHubActions', () => {
  it('orders actions by the Hub priority contract and commitments chronologically', () => {
    const actions: HubAction[] = [
      { id: 'match', kind: 'match', title: 'Match' },
      { id: 'later', kind: 'commitment', title: 'Later', sortAt: '2026-10-06T10:00:00' },
      { id: 'inbox', kind: 'inbox', title: 'Inbox' },
      { id: 'request', kind: 'request', title: 'Request' },
      { id: 'trip', kind: 'trip', title: 'Trip' },
      { id: 'earlier', kind: 'commitment', title: 'Earlier', sortAt: '2026-10-05T09:00:00' },
    ];

    expect(rankHubActions(actions).map((action) => action.id)).toEqual([
      'earlier',
      'later',
      'request',
      'inbox',
      'trip',
      'match',
    ]);
  });

  it('does not mutate its input', () => {
    const actions: HubAction[] = [
      { id: 'trip', kind: 'trip', title: 'Trip' },
      { id: 'request', kind: 'request', title: 'Request' },
    ];
    rankHubActions(actions);
    expect(actions.map((action) => action.id)).toEqual(['trip', 'request']);
  });
});
