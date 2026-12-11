import { useId, type ReactNode } from 'react';
import type { LucideIcon } from '@/components/icons';

/**
 * A titled part of a settings card. Used where several related controls share
 * one card (Sign-in methods, Where you're signed in) instead of each taking a
 * card of its own. A rule separates it from the part above.
 */
export function SubSection({
  icon: Icon,
  title,
  badge,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  badge?: ReactNode;
  description?: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 border-t border-border pt-6 first:border-t-0 first:pt-0"
    >
      <div className="flex flex-col gap-1">
        <h3 id={id} className="flex items-center gap-2.5 font-semibold">
          <Icon size={18} aria-hidden className="shrink-0 text-muted-foreground" />
          {title}
          {badge}
        </h3>
        {description && <p className="text-13 text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
