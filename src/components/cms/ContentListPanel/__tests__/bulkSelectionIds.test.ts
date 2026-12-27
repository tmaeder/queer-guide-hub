import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Row keys are `<type>-<uuid>`. Passing them on as ids made every bulk action
// call the database with an invalid uuid.
it('hands record ids, not row keys, to the bulk actions', () => {
  const source = readFileSync(
    join(process.cwd(), 'src/components/cms/ContentListPanel/index.tsx'),
    'utf8',
  );
  const bar = source.slice(source.indexOf('<BulkActionsBar'));
  const selections = bar.slice(bar.indexOf('selections={'), bar.indexOf('onClear'));
  expect(selections).toContain('id: item.id');
  expect(selections).not.toContain('Array.from(c.selected)');
});
