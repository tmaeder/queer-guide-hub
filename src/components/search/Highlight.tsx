import { Fragment } from 'react';
import { HL_END as END, HL_START as START } from '@/lib/searchHighlight';

/**
 * Renders a Typesense highlight. The worker marks matched terms with U+0001 …
 * U+0002 instead of HTML (Typesense does not escape the text around its tags),
 * so this is the only place a match becomes markup, and it never goes through
 * innerHTML. Text without markers renders as plain text; `fallback` is used when
 * there is no highlight at all.
 *
 * The match is bold AND underlined on a tint, so colour is never the only cue
 * (WCAG 1.4.1). The tint is the yellow track with ink type in both themes.
 */
export function Highlight({ text, fallback }: { text?: string | null; fallback?: string | null }) {
  const value = text || fallback || '';
  if (!value.includes(START)) return <>{value}</>;
  const parts = value.split(START);
  return (
    <>
      {parts.map((part, i) => {
        if (i === 0) return <Fragment key={i}>{part}</Fragment>;
        const end = part.indexOf(END);
        const marked = end === -1 ? part : part.slice(0, end);
        const rest = end === -1 ? '' : part.slice(end + 1);
        return (
          <Fragment key={i}>
            <mark className="rounded-badge bg-track-yellow px-0.5 font-bold text-track-ring underline decoration-1 underline-offset-2">
              {marked}
            </mark>
            {rest}
          </Fragment>
        );
      })}
    </>
  );
}
