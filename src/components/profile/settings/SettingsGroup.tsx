import { useId, type ReactNode } from 'react';

/**
 * A labelled run of cards inside one settings section, e.g. Privacy's "Who
 * sees you" and "What you see". The label is an eyebrow, not a heading: the
 * cards below carry the h3s and a heading between them and the section's h2
 * would leave them a level too deep.
 */
export function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <p id={id} className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      {children}
    </section>
  );
}
