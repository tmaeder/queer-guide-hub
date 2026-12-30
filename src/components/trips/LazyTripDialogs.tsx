import { Suspense, type ComponentProps } from 'react';
import { lazyRetry } from '@/utils/lazyRetry';

// The global trip controls mount on every page. Load the forms and their
// destination queries only when a capture action actually needs a dialog.
const AddDialog = lazyRetry(() =>
  import('./AddToTripDialog').then((m) => ({ default: m.AddToTripDialog })),
);
const CreateDialog = lazyRetry(() =>
  import('./CreateTripDialog').then((m) => ({ default: m.CreateTripDialog })),
);

export function AddToTripDialog(props: ComponentProps<typeof AddDialog>) {
  return (
    <Suspense fallback={null}>
      <AddDialog {...props} />
    </Suspense>
  );
}

export function CreateTripDialog(props: ComponentProps<typeof CreateDialog>) {
  return (
    <Suspense fallback={null}>
      <CreateDialog {...props} />
    </Suspense>
  );
}
