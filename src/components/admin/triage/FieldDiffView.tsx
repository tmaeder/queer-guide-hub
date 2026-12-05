/* eslint-disable react-refresh/only-export-components -- intentionally co-locates helpers/constants with the primary component */

import { cn } from '@/lib/utils';
import { StructuredValue } from './StructuredDataView';

interface FieldDiff {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

interface FieldDiffViewProps {
  diffs: FieldDiff[];
}

export function FieldDiffView({ diffs }: FieldDiffViewProps) {
  if (diffs.length === 0) {
    return <p className="text-xs text-muted-foreground px-4 py-2">No changes detected.</p>;
  }

  return (
    <div className="divide-y">
      {diffs.map((d) => (
        <div key={d.field} className="px-4 py-2 bg-muted/30">
          <p className="text-2xs font-medium text-muted-foreground uppercase tracking-wider mb-1">
            {d.field}
          </p>
          {d.oldValue !== undefined && d.oldValue !== null && (
            <div className="mb-1 border-l-2 border-border pl-2 text-xs text-muted-foreground opacity-75">
              <span className="sr-only">Existing value: </span>
              <StructuredValue value={d.oldValue} field={d.field} />
            </div>
          )}
          <div className={cn('border-l-2 border-foreground pl-2 text-xs font-medium')}>
            <span className="sr-only">Proposed value: </span>
            <StructuredValue value={d.newValue} field={d.field} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function computeFieldDiffs(
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null,
): FieldDiff[] {
  if (!newData) return [];
  if (!oldData) {
    return Object.entries(newData).map(([field, newValue]) => ({
      field,
      oldValue: undefined,
      newValue,
    }));
  }

  const diffs: FieldDiff[] = [];
  const allKeys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);
  for (const key of allKeys) {
    const ov = oldData[key];
    const nv = newData[key];
    if (JSON.stringify(ov) !== JSON.stringify(nv)) {
      diffs.push({ field: key, oldValue: ov, newValue: nv });
    }
  }
  return diffs;
}
