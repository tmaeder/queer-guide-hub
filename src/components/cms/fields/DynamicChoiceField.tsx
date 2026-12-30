import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '@/hooks/useDebounce';
import { untypedFrom } from '@/integrations/supabase/untyped';
import type { FieldProps } from './FieldRenderer';
import { SelectField } from './SelectField';
import { MultiSelectField } from './MultiSelectField';
import { selectableOptions, useManagedOptions } from '@/hooks/useManagedOptions';

export function DynamicChoiceField(props: FieldProps) {
  return props.field.dynamicOptions?.searchByLabel
    ? <RelationSearch key={props.field.name} {...props} />
    : <ManagedChoice {...props} />;
}

function RelationSearch(props: FieldProps) {
  const { field, value, disabled } = props;
  const { table, labelColumn, valueColumn } = field.dynamicOptions!;
  const [search, setSearch] = useState('');
  const term = useDebounce(search.trim(), 250);
  const result = useQuery({
    queryKey: ['cms-relation', table, labelColumn, valueColumn, term, value],
    queryFn: async ({ signal }) => {
      const read = async (selected: boolean) => {
        let query = untypedFrom(table).select(valueColumn + ',' + labelColumn);
        if (selected) query = query.eq(valueColumn, String(value));
        else if (term) query = query.ilike(labelColumn, '%' + term + '%');
        const { data, error } = await query.order(labelColumn).order(valueColumn).limit(50).abortSignal(signal);
        if (error) throw error;
        return ((data ?? []) as unknown as Record<string, unknown>[]).map(row => ({
          value: String(row[valueColumn]), label: String(row[labelColumn] ?? row[valueColumn]),
        }));
      };
      const options = await read(false);
      // Never silently select the first match when the stored record is outside the page.
      if (value && !options.some(option => option.value === value)) {
        const [current] = await read(true);
        options.unshift(current ?? { value: String(value), label: String(value) });
      }
      return options;
    },
  });
  return (
    <div className="space-y-2">
      <input type="search" aria-label={'Search ' + field.label} placeholder={'Search ' + field.label}
        className="h-10 w-full rounded-element border bg-background px-4 text-sm"
        value={search} onChange={event => setSearch(event.target.value)} disabled={disabled}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
      <SelectField {...props} field={{ ...field, options: result.data ?? [] }} disabled={disabled || result.isPending || result.isError} />
      {result.isError ? <button type="button" onClick={() => void result.refetch()}>Could not load choices. Retry</button>
        : <p className="text-sm text-muted-foreground" role="status">{result.isFetching ? 'Searching…' : 'Up to 50 matches. Refine your search to see more.'}</p>}
    </div>
  );
}

function ManagedChoice(props: FieldProps) {
  const { field, value, allValues } = props;
  const source = field.dynamicOptions!;
  const scoped =
    source.table === 'taxonomy_terms' && field.name === 'parent_id'
      ? { ...source, filters: { ...source.filters, taxonomy: String(allValues?.taxonomy ?? '') } }
      : source;
  const result = useManagedOptions(scoped);
  const browse = source.table === 'taxonomy_terms' && !!source.valuePrefix;
  const ancestry = useManagedOptions(browse ? { ...source, valuePrefix: undefined } : undefined);
  const byId = new Map(ancestry.options.map((option) => [String(option.data?.id), option]));
  const selected = new Set(Array.isArray(value) ? value : [value]);
  const group = ancestry.options.find(
    (option) => option.value === `group:${allValues?.subcategory_group ?? ''}`,
  );
  const available = result.options.filter((option) => {
    if (!browse || selected.has(option.value)) return true;
    if (field.name === 'subcategory_fine' && option.data?.parent_id !== group?.data?.id)
      return false;
    let parent = option.data?.parent_id;
    const seen = new Set<unknown>();
    while (parent) {
      if (seen.has(parent)) return false;
      seen.add(parent);
      const ancestor = byId.get(String(parent));
      if (!ancestor?.active) return false;
      parent = ancestor.data?.parent_id;
    }
    return true;
  });
  const options = selectableOptions(available, value).filter(
    (option) => field.name !== 'parent_id' || option.value !== allValues?.id,
  );
  const Component = field.type === 'multiselect' ? MultiSelectField : SelectField;
  const loading = result.loading || (browse && ancestry.loading);
  const error = result.error ?? (browse ? ancestry.error : null);
  const onChange = (next: unknown) => {
    if (field.name === 'subcategory_group' && next !== value)
      props.setFields?.({ subcategory_fine: null });
    props.onChange(next === '' && (source.valueColumn === 'id' || browse) ? null : next);
  };
  return (
    <div>
      <Component
        {...props}
        field={{ ...field, options }}
        onChange={onChange}
        disabled={props.disabled || loading || !!error}
      />
      {loading && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading choices…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}{' '}
          <button
            type="button"
            className="underline"
            onClick={() => {
              result.retry();
              if (browse) ancestry.retry();
            }}
          >
            Retry
          </button>
        </p>
      )}
    </div>
  );
}
