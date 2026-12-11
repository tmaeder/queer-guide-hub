import { describe, expect, it } from 'vitest';
import { selectStaffInboxRows, type StaffInboxRow } from './staffInbox';
const rows: StaffInboxRow[] = [
  {
    id: 'old',
    sender: 'Zoe',
    subject: 'Partnership',
    body: 'Taipei address',
    source: 'contact',
    category: 'partnerships',
    address: '',
    date: '2026-01-01',
    status: 'open',
  },
  {
    id: 'safety',
    sender: 'Sam',
    subject: 'Urgent',
    body: 'Report',
    source: 'email',
    category: '',
    address: 'safety@queer.guide',
    date: '2026-12-01',
    status: 'open',
  },
  {
    id: 'bug',
    sender: 'Ana',
    subject: 'Upload',
    body: 'Profile',
    source: 'report',
    category: 'bug',
    address: '',
    date: '2026-11-01',
    status: 'open',
  },
  {
    id: 'answered',
    sender: 'Ben',
    subject: 'Contact',
    body: 'Taipei address',
    source: 'contact',
    category: 'partnerships',
    address: '',
    date: '2025-01-01',
    status: 'answered',
  },
];
const options = { search: '', source: 'all', status: 'all', sort: 'auto' as const };
describe('staff inbox selection', () => {
  it('prioritizes safety mailboxes and bugs, retaining unanswered older ordinary requests before answered ones', () => {
    expect(selectStaffInboxRows(rows, options).map((row) => row.id)).toEqual([
      'safety',
      'bug',
      'old',
      'answered',
    ]);
    expect(rows[0].id).toBe('old');
  });
  it('combines case-insensitive body search, source and status filters', () => {
    expect(
      selectStaffInboxRows(rows, {
        ...options,
        search: ' TAIPEI ',
        source: 'contact',
        status: 'open',
      }).map((row) => row.id),
    ).toEqual(['old']);
    expect(selectStaffInboxRows(rows, { ...options, search: 'missing' })).toEqual([]);
  });
  it('supports chronological and alphabetical order without automatic priorities overriding manual choice', () => {
    expect(selectStaffInboxRows(rows, { ...options, sort: 'oldest' }).map((row) => row.id)).toEqual(
      ['answered', 'old', 'bug', 'safety'],
    );
    expect(selectStaffInboxRows(rows, { ...options, sort: 'newest' }).map((row) => row.id)).toEqual(
      ['safety', 'bug', 'old', 'answered'],
    );
    expect(selectStaffInboxRows(rows, { ...options, sort: 'sender' }).map((row) => row.id)).toEqual(
      ['bug', 'answered', 'safety', 'old'],
    );
  });
});
