/**
 * The contribute surface's branch vocabulary.
 *
 * One entry point (the FAB) opens one dialog, and the dialog hosts four
 * different things a reader might want to do. This file is the only place that
 * names them, so the chooser, the URL `?intent=` param, the `/submit*` page
 * mounts and the lazy-loading map cannot drift from each other.
 *
 * Kept deliberately tiny and dependency-free: it is imported by the eagerly
 * loaded shell, while each branch's actual implementation is lazy. Adding a
 * `lucide-react` icon or a form import here would pull it into the chunk that
 * ships on every public route.
 */

export const CONTRIBUTE_INTENTS = ['feedback', 'correction', 'add', 'scan'] as const;

export type ContributeIntent = (typeof CONTRIBUTE_INTENTS)[number];

/**
 * Which branches an anonymous reader can actually complete.
 *
 * This is NOT a UI preference — it mirrors the database. RLS on
 * `community_submissions` permits an anon INSERT only for
 * `content_type IN ('feedback','correction')`; every other content type
 * requires `submitted_by = auth.uid()`. So `add` and `scan` cannot be finished
 * without an account no matter what the client renders, and the chooser says
 * so up front rather than letting someone fill a form that cannot be saved.
 *
 * Do not "fix" this by widening the anon policy. Entity submissions flow into
 * `ingestion_staging` and from there into the live directory; an unauthenticated
 * write path to it has nothing but a honeypot standing in front of it.
 */
export const ANON_CAPABLE_INTENTS: readonly ContributeIntent[] = ['feedback', 'correction'];

/**
 * Dialog/page title per branch. Lives here rather than beside the surface
 * component so that file exports only components (react-refresh), and so the
 * title cannot drift from the intent list it is keyed on.
 */
export const BRANCH_TITLES: Record<ContributeIntent, string> = {
  feedback: 'Share feedback',
  correction: 'Suggest a correction',
  add: 'Add something new',
  scan: 'Scan a flyer or link',
};

export function isContributeIntent(value: unknown): value is ContributeIntent {
  return typeof value === 'string' && (CONTRIBUTE_INTENTS as readonly string[]).includes(value);
}

export function isAnonCapable(intent: ContributeIntent): boolean {
  return ANON_CAPABLE_INTENTS.includes(intent);
}

/**
 * Read the branch out of a query string, or null for the chooser.
 *
 * Returns null for an unrecognised value rather than throwing: `?intent=`
 * is a user-editable URL, and a typo should land on the chooser, not an
 * error screen.
 */
export function intentFromSearch(search: string): ContributeIntent | null {
  const raw = new URLSearchParams(search).get('intent');
  return isContributeIntent(raw) ? raw : null;
}
