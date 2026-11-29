import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import SubmitForm from '@/pages/SubmitForm';
import {
  primarySubmissionTypes,
  moreSubmissionTypes,
  submissionRegistry,
} from '@/config/submissionRegistry';

/**
 * "Add something new" — the registry-driven create wizards.
 *
 * This deliberately RENDERS `SubmitForm` rather than reimplementing it.
 * `SubmitForm` is already a self-contained, registry-driven, RHF+Zod wizard
 * with a step indicator, duplicate warning, series carry-over and city
 * auto-detect; the merge is about there being one implementation reachable
 * from one place, not about rewriting a working form inside a dialog. A second
 * copy of that wizard is exactly the duplication this whole change removes.
 *
 * So this file is only the type picker in front of it, which the `/submit` hub
 * used to own as a page of cards.
 *
 * Importing `SubmitForm` here is what pulls in `contentTypes/*` — about 3,300
 * lines of field definitions — which is precisely why `ContributeSurface`
 * loads this branch lazily instead of at the top of the module.
 */
export function AddBranch({
  /** Pre-selected type, e.g. from `/submit/venue`. */
  initialType,
  onCancel,
}: {
  initialType?: string;
  onCancel: () => void;
}) {
  const [type, setType] = useState<string | null>(
    initialType && submissionRegistry[initialType] ? initialType : null,
  );

  // `embedded` drops SubmitForm's page container, its own back button and its
  // big heading — the dialog supplies all three. The form, its validation and
  // its write path are untouched.
  if (type) return <SubmitForm contentType={type} embedded />;

  const groups = [
    { label: 'Most common', types: primarySubmissionTypes },
    { label: 'More ways to contribute', types: moreSubmissionTypes },
  ];

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <div key={group.label}>
          <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            {group.label}
          </p>
          <ul className="flex flex-col gap-2">
            {group.types.map((t) => {
              const Icon = t.icon;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setType(t.id)}
                    className="group/add flex w-full items-center gap-4 rounded-element border border-border-hairline bg-card p-4 text-left transition-colors hover:border-foreground/30 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-element bg-muted transition-colors group-hover/add:bg-foreground group-hover/add:text-background">
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="flex flex-1 flex-col">
                      <span className="text-sm font-semibold">{t.label}</span>
                      <span className="mt-0.5 text-xs text-muted-foreground">{t.description}</span>
                    </span>
                    <ArrowRight
                      size={14}
                      aria-hidden="true"
                      className="shrink-0 text-muted-foreground transition-transform group-hover/add:translate-x-0.5"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <button
        type="button"
        onClick={onCancel}
        className="self-end text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
      >
        Cancel
      </button>
    </div>
  );
}
