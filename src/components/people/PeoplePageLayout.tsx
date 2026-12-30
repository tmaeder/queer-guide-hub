import type { ReactNode } from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PeopleNav } from './PeopleNav';

/** Shared frame for Meet's task pages; embedded bodies supply no extra gutters. */
export function PeoplePageLayout({
  title,
  description,
  actions,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageContainer className="space-y-6">
      <PeopleNav />
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border-hairline pb-6">
        <div className="min-w-0 space-y-4">
          <h1 className="font-display text-display">{title}</h1>
          {description ? <p className="max-w-prose text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-4">{actions}</div> : null}
      </header>
      {children}
    </PageContainer>
  );
}
