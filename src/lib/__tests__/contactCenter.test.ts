import { describe, expect, it } from 'vitest';
import { responseTarget, type ContactTicket } from '../contactCenter';
const ticket = {
  response_due_at: '2026-12-12T12:00:00Z',
  status: 'open',
  first_response_at: null,
} as ContactTicket;
describe('First-response targets', () => {
  it('distinguishes overdue, due, resolved and answered requests', () => {
    expect(responseTarget(ticket, Date.parse('2026-12-12T11:30:00Z'))).toBe('Due in 30m');
    expect(responseTarget(ticket, Date.parse('2026-12-12T13:30:00Z'))).toBe('2h overdue');
    expect(responseTarget({ ...ticket, status: 'resolved' })).toBe('Resolved');
    expect(responseTarget({ ...ticket, first_response_at: '2026-12-12T11:00:00Z' })).toBe(
      'First response sent',
    );
  });
});
