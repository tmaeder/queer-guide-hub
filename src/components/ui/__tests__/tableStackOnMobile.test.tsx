/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

const mobile = vi.hoisted(() => ({ value: true }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => mobile.value }));

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../table';

const sample = (stackOnMobile: boolean) => (
  <Table variant="admin" stackOnMobile={stackOnMobile}>
    <TableHeader>
      <TableRow>
        <TableHead>Merchant</TableHead>
        <TableHead>Clicks</TableHead>
        <TableHead>Rate</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      <TableRow>
        <TableCell>Acme</TableCell>
        <TableCell>12</TableCell>
        <TableCell data-label="Custom">4%</TableCell>
      </TableRow>
      <TableRow>
        <TableCell colSpan={3}>No more rows</TableCell>
      </TableRow>
    </TableBody>
  </Table>
);

describe('Table stackOnMobile', () => {
  it('stacks rows and labels cells from their column header on phones', () => {
    mobile.value = true;
    const { container } = render(sample(true));
    expect(container.querySelector('table')).toHaveClass('admin-table-cards');
    const cells = container.querySelectorAll('tbody tr:first-child td');
    expect(cells[0]).toHaveAttribute('data-primary');
    expect(cells[1]).toHaveAttribute('data-label', 'Clicks');
    // A label the caller set wins.
    expect(cells[2]).toHaveAttribute('data-label', 'Custom');
    // A spanning empty-state cell is not labelled.
    expect(container.querySelector('td[colspan="3"]')).not.toHaveAttribute('data-label');
  });

  it('stays a table on desktop and when not opted in', () => {
    mobile.value = false;
    expect(render(sample(true)).container.querySelector('table')).not.toHaveClass(
      'admin-table-cards',
    );
    mobile.value = true;
    expect(render(sample(false)).container.querySelector('table')).not.toHaveClass(
      'admin-table-cards',
    );
  });
});
