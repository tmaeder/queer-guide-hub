import { Suspense } from 'react';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { useAdminEditMode } from '@/hooks/useAdminEditMode';
import { lazyRetry } from '@/utils/lazyRetry';
import type { EditableProps } from './Editable.impl';

export type { EditableProps } from './Editable.impl';

const EditableImpl = lazyRetry(() =>
  import('./Editable.impl').then((module) => ({ default: module.Editable })),
);

export function Editable(props: EditableProps) {
  const { isAdmin } = useAdminEditMode();
  if (!isAdmin || props.disabled) return props.children as React.ReactElement;

  return (
    <ErrorBoundary section="inline-editor" fallback={<>{props.children}</>}>
      <Suspense fallback={props.children}>
        <EditableImpl {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
