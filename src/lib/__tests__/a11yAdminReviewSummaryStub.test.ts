import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// e2e/a11y-admin.spec.ts runs against the production database on every PR and
// opens ~40 admin routes as fresh pages. Without the stub, each route's sidebar
// calls get_admin_review_work_summary (~1.7 s of database time). This keeps the
// stub from being dropped, and keeps it answering with the fields the sidebar
// badge renders (AdminSidebar reads human_total / ready_total /
// decisions_total and overdue_total).

const spec = readFileSync(join(process.cwd(), 'e2e/a11y-admin.spec.ts'), 'utf8');
const code = spec.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const sidebar = readFileSync(
  join(process.cwd(), 'src/components/admin/shell/AdminSidebar.tsx'),
  'utf8',
);

describe('a11y admin spec answers the review summary locally', () => {
  it('routes the RPC to a fixed response before each route test', () => {
    const before = code.indexOf('test.beforeEach(');
    const firstRouteTest = code.indexOf('for (const route of ADMIN_ROUTES)');
    expect(before).toBeGreaterThan(-1);
    expect(before).toBeLessThan(firstRouteTest);
    const hook = code.slice(before, firstRouteTest);
    expect(hook).toContain("page.route('**/rest/v1/rpc/get_admin_review_work_summary'");
    expect(hook).toContain('route.fulfill(');
    expect(hook).toContain('JSON.stringify(REVIEW_SUMMARY_STUB)');
  });

  it('gives the sidebar badge non-zero totals so it is still rendered and scanned', () => {
    for (const field of ['human_total', 'overdue_total']) {
      expect(sidebar).toContain(`review.data?.${field}`);
      expect(code).toMatch(new RegExp(`\\b${field}: [1-9]`));
    }
  });
});
