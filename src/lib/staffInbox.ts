export const staffInboxSortOptions = [
  'auto',
  'newest',
  'oldest',
  'sender',
  'subject',
  'source',
] as const;
export type StaffInboxSort = (typeof staffInboxSortOptions)[number];
export type StaffInboxStatus = 'open' | 'answered' | 'completed';
export interface StaffInboxRow {
  id: string;
  sender: string;
  subject: string;
  body: string;
  source: string;
  category: string;
  address: string;
  date: string;
  status: StaffInboxStatus;
}

export function staffInboxPriority(row: Pick<StaffInboxRow, 'category' | 'address'>) {
  const category = row.category.toLowerCase();
  const mailbox = row.address.toLowerCase().split('@')[0];
  if (
    ['safety', 'security', 'abuse', 'legal', 'dmca', 'privacy'].includes(category) ||
    ['safety', 'security', 'abuse', 'legal', 'dmca', 'privacy'].includes(mailbox)
  )
    return 0;
  if (['bug', 'bugs'].includes(category) || ['bug', 'bugs'].includes(mailbox)) return 1;
  return 2;
}

export function selectStaffInboxRows<T extends StaffInboxRow>(
  rows: T[],
  options: { search: string; source: string; status: string; sort: StaffInboxSort },
): T[] {
  const search = options.search.trim().toLocaleLowerCase();
  const date = (row: T) => Date.parse(row.date) || 0;
  return rows
    .filter(
      (row) =>
        (options.source === 'all' || row.source === options.source) &&
        (options.status === 'all' || row.status === options.status) &&
        (!search ||
          [row.sender, row.subject, row.body, row.address, row.category, row.source].some((value) =>
            value.toLocaleLowerCase().includes(search),
          )),
    )
    .sort((a, b) => {
      let order: number;
      if (options.sort === 'auto') {
        order =
          staffInboxPriority(a) - staffInboxPriority(b) ||
          Number(a.status !== 'open') - Number(b.status !== 'open') ||
          date(a) - date(b);
      } else if (options.sort === 'oldest') order = date(a) - date(b);
      else if (options.sort === 'newest') order = date(b) - date(a);
      else
        order = a[options.sort].localeCompare(b[options.sort], undefined, { sensitivity: 'base' });
      return order || date(b) - date(a) || a.id.localeCompare(b.id);
    });
}
