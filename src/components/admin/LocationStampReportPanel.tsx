import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { AdminStat } from '@/components/admin/primitives/AdminStat';
import { AdminTableSkeleton } from '@/components/admin/primitives/AdminLoading';
import {
  AdminSimpleTable,
  type AdminSimpleColumn,
} from '@/components/admin/primitives/AdminSimpleTable';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useLocationStampReport, type LocationStampReport } from '@/hooks/useLocationStamp';
import { stampFieldLabel, stampValueText } from '@/lib/cms/locationStampLabels';
import { cmsEditPath } from '@/lib/cmsLinks';

type FieldRow = LocationStampReport['fields'][number];
type Attempt = LocationStampReport['recent'][number];

const number = { align: 'right', cellClassName: 'tabular-nums' } as const;
const FIELD_COLUMNS: readonly AdminSimpleColumn<FieldRow>[] = [
  { key: 'field', header: 'Field', render: (r) => stampFieldLabel(r.field) },
  { key: 'automatic', header: 'By imports and jobs', ...number, render: (r) => r.automatic },
  { key: 'accepted', header: 'Later confirmed as right', ...number, render: (r) => r.accepted },
  { key: 'people', header: 'By people', ...number, render: (r) => r.by_people },
];
// Record links are ids of other rows; the sentence "was linked elsewhere" is all a reader needs.
const isLink = (field: string) => field.endsWith('_id');
const ATTEMPT_COLUMNS: readonly AdminSimpleColumn<Attempt>[] = [
  {
    key: 'name',
    header: 'Location',
    render: (r) => (
      <LocalizedLink to={cmsEditPath('venues', r.venue_id) ?? '/admin'} className="underline">
        {r.name}
        {r.city ? `, ${r.city}` : ''}
      </LocalizedLink>
    ),
  },
  { key: 'field', header: 'Field', render: (r) => stampFieldLabel(r.field) },
  {
    key: 'stamped',
    header: 'Checked value',
    render: (r) => (isLink(r.field) ? '' : stampValueText(r.stamped_value)),
  },
  {
    key: 'attempted',
    header: 'New value',
    render: (r) => (isLink(r.field) ? 'Another record' : stampValueText(r.attempted_value)),
  },
  {
    key: 'writer',
    header: 'Changed by',
    render: (r) => `${r.by_person ? 'Person' : r.writer}${r.hits > 1 ? ` (${r.hits}x)` : ''}`,
  },
  {
    key: 'seen',
    header: 'Last',
    render: (r) => new Date(r.last_seen_at).toLocaleDateString(),
  },
];

/** What a write lock on checked locations would have stopped. Nothing is stopped today. */
export function LocationStampReportPanel() {
  const { data, isLoading, isError } = useLocationStampReport();
  if (isLoading) return <AdminTableSkeleton />;
  if (isError || !data)
    return (
      <p role="alert" className="text-sm text-destructive">
        Could not load the report. Reload to try again.
      </p>
    );
  const sum = (key: 'automatic' | 'accepted') => data.fields.reduce((n, r) => n + r[key], 0);
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Changes to values a person had checked. They went through: nothing is locked yet.
      </p>
      {!data.recording && (
        <p role="alert" className="text-sm text-destructive">
          Recording is off. The numbers below are not complete.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <AdminStat label="Checked locations" value={data.locations} />
        <AdminStat label="Changes a lock would have stopped" value={sum('automatic')} />
        <AdminStat label="Of those, later confirmed as right" value={sum('accepted')} />
      </div>
      {data.fields.length === 0 ? (
        <AdminEmpty noun="changes to checked values" />
      ) : (
        <>
          <AdminSimpleTable
            caption="Changes to checked values by field"
            emptyNoun="changes"
            columns={FIELD_COLUMNS}
            rows={data.fields}
            rowKey={(r) => r.field}
          />
          <AdminSimpleTable
            caption="Latest changes to checked values"
            emptyNoun="changes"
            columns={ATTEMPT_COLUMNS}
            rows={data.recent}
            rowKey={(r) => String(r.id)}
          />
        </>
      )}
    </div>
  );
}
