import { useState, type ReactNode } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TagChipHoverContent } from '@/components/tags/TagChipHover';

const TERM_LINK =
  'underline decoration-border decoration-dotted underline-offset-4 hover:decoration-foreground';

/**
 * A checklist term: links to its glossary tag and shows the glossary
 * definition on hover/focus. Without a tag it falls back to `description` in a
 * hover card, so every term still explains itself.
 */
export function KinkTerm({
  tagSlug,
  description,
  children,
  className = '',
}: {
  tagSlug?: string | null;
  description?: string | null;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (tagSlug) {
    return (
      <HoverCard open={open} onOpenChange={setOpen} openDelay={250} closeDelay={100}>
        <HoverCardTrigger asChild>
          <LocalizedLink
            to={`/tags/${encodeURIComponent(tagSlug)}`}
            className={`${TERM_LINK} ${className}`}
          >
            {children}
          </LocalizedLink>
        </HoverCardTrigger>
        {/* Mounted only while open: one preview fetch per hovered term, not per term. */}
        {open && <TagChipHoverContent slug={tagSlug} />}
      </HoverCard>
    );
  }
  if (description) {
    return (
      <HoverCard openDelay={250} closeDelay={100}>
        <HoverCardTrigger asChild>
          <span
            tabIndex={0}
            className={`cursor-help underline decoration-border decoration-dotted underline-offset-4 ${className}`}
          >
            {children}
          </span>
        </HoverCardTrigger>
        <HoverCardContent align="start" className="w-72 text-13">
          {description}
        </HoverCardContent>
      </HoverCard>
    );
  }
  return <span className={className}>{children}</span>;
}
