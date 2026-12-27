import type { ReactNode } from 'react';
import { descriptionContent } from '@/lib/descriptionText';
import { sanitizeDescription } from '@/lib/sanitize';
import { cn } from '@/lib/utils';

/**
 * A stored description on a public page, plain or HTML. The one renderer for
 * both, so no page prints tags and none injects them unsanitized.
 */
export function DescriptionText({
  text,
  className,
  children,
}: {
  text: string | null | undefined;
  className?: string;
  /** Renders plain text, e.g. with glossary links. Formatted HTML skips it. */
  children?: (text: string) => ReactNode;
}) {
  const content = descriptionContent(text);
  if (content.kind === 'text') {
    if (!content.text) return null;
    return (
      <p className={cn('whitespace-pre-line', className)}>
        {children ? children(content.text) : content.text}
      </p>
    );
  }
  return (
    <div
      className={cn(
        '[&_a]:underline [&_a]:underline-offset-4 [&_blockquote]:border-l-2 [&_blockquote]:pl-4',
        '[&_h3]:text-title [&_h3]:font-bold [&_h4]:font-bold [&_li]:ml-6 [&_ol]:list-decimal [&_ul]:list-disc',
        '[&>*+*]:mt-4',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: sanitizeDescription(content.html) }}
    />
  );
}
