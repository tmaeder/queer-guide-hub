import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { LucideIcon, X } from '@/components/icons';

interface EmptyStateAction {
  label: string;
  onClick: () => void;
  variant?: 'default' | 'outline' | 'ghost' | 'brand';
}

export interface EmptyStateFilterChip {
  label: string;
  onRemove: () => void;
}

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  primaryAction?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  mood?: 'neutral' | 'encouraging' | 'playful';
  /**
   * 'empty' (default) = module has no data; preserves legacy render.
   * 'filtered' = data exists but filters yielded zero results; renders
   *   the active-filter chip row and a default "Reset filters" action
   *   when onResetFilters is provided and no explicit secondaryAction is set.
   */
  variant?: 'empty' | 'filtered';
  activeFilters?: EmptyStateFilterChip[];
  onResetFilters?: () => void;
  resetFiltersLabel?: string;
  /** Optional custom content below the description (e.g., dialog triggers) */
  children?: React.ReactNode;
}

const stateContent = 'flex min-w-0 flex-col items-center px-6 py-10 text-center sm:px-8 md:py-12';
const stateActions =
  'state-actions flex w-full flex-col items-stretch justify-center gap-4 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center';

export const EmptyState = ({
  icon: Icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  mood = 'neutral',
  variant = 'empty',
  activeFilters,
  onResetFilters,
  resetFiltersLabel,
  children,
}: EmptyStateProps) => {
  const { t } = useTranslation();
  const titleId = React.useId();
  const hasActions =
    primaryAction || secondaryAction || (variant === 'filtered' && onResetFilters) || children;
  // Neutral empties stay quiet; encouraging / playful ones get the ink icon.
  const iconTone = mood === 'neutral' ? 'text-muted-foreground' : 'text-foreground';

  return (
    <Card data-slot="empty-state" data-variant={variant} role="region" aria-labelledby={titleId}>
      <CardContent className={stateContent}>
        <div
          aria-hidden
          className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-muted"
        >
          <Icon size={24} className={iconTone} />
        </div>
        {/* Content titles use the body family rather than the page display face. */}
        <h2
          id={titleId}
          className="mb-2 max-w-lg break-words font-sans text-title font-bold text-balance"
        >
          {title}
        </h2>
        <p className="mx-auto max-w-md text-15 leading-relaxed text-muted-foreground">
          {description}
        </p>
        {variant === 'filtered' && activeFilters && activeFilters.length > 0 && (
          <div
            className="mt-6 flex max-w-full flex-wrap justify-center gap-2"
            data-testid="empty-state-active-filters"
          >
            {activeFilters.map((chip, i) => (
              <span
                key={`${chip.label}-${i}`}
                className="inline-flex max-w-full items-center gap-1 rounded-element bg-muted ps-4 pe-1 text-13"
              >
                <span className="min-w-0 break-words">{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={`${t('common.remove', 'Remove')} ${chip.label}`}
                  className="inline-flex h-4 w-4 min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-muted"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        {hasActions && (
          <div className={`${stateActions} mt-6`}>
            {primaryAction && (
              <Button
                variant={primaryAction.variant || 'default'}
                onClick={primaryAction.onClick}
                className="px-6"
              >
                {primaryAction.label}
              </Button>
            )}
            {secondaryAction ? (
              <Button
                variant={secondaryAction.variant || 'outline'}
                onClick={secondaryAction.onClick}
              >
                {secondaryAction.label}
              </Button>
            ) : (
              variant === 'filtered' &&
              onResetFilters && (
                <Button variant="outline" onClick={onResetFilters}>
                  {resetFiltersLabel ?? t('common.resetFilters', 'Reset filters')}
                </Button>
              )
            )}
            {children}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

/**
 * Loading timeout state — shown when data takes longer than expected.
 */
interface LoadingTimeoutProps {
  message?: string;
  onRetry: () => void;
}

export const LoadingTimeout = ({ message, onRetry }: LoadingTimeoutProps) => {
  const { t } = useTranslation();
  const text =
    message ??
    t(
      'common.loadingTimeout',
      'This is taking longer than expected. Please check your connection or try again.',
    );
  return (
    <Card>
      <CardContent className={stateContent}>
        <p className="mb-6 max-w-md text-15 leading-relaxed text-muted-foreground">{text}</p>
        <Button variant="outline" onClick={onRetry}>
          {t('common.tryAgain', 'Try Again')}
        </Button>
      </CardContent>
    </Card>
  );
};

/**
 * Inline error state — shown when a data fetch fails.
 */
interface ErrorStateAction {
  label: string;
  onClick: () => void;
  variant?: 'default' | 'outline' | 'ghost' | 'brand';
}

interface ErrorStateProps {
  message?: string;
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  primaryAction?: ErrorStateAction;
  secondaryAction?: ErrorStateAction;
}

export const ErrorState = ({
  message,
  title,
  description,
  onRetry,
  retryLabel,
  primaryAction,
  secondaryAction,
}: ErrorStateProps) => {
  const { t } = useTranslation();
  const headline =
    title ??
    message ??
    t('common.errorLoadingData', 'Something went wrong while loading data. Please try again.');
  return (
    <Card>
      <CardContent className={stateContent}>
        <div role="alert" aria-live="polite" className="w-full">
          <h2
            className={`mx-auto max-w-lg break-words font-sans text-title font-bold text-destructive text-balance ${description ? 'mb-2' : 'mb-4'}`}
          >
            {headline}
          </h2>
          {description && (
            <p className="mx-auto mb-6 max-w-md text-15 leading-relaxed text-muted-foreground">
              {description}
            </p>
          )}
          <div className={stateActions}>
            {primaryAction && (
              <Button variant={primaryAction.variant ?? 'default'} onClick={primaryAction.onClick}>
                {primaryAction.label}
              </Button>
            )}
            {secondaryAction && (
              <Button
                variant={secondaryAction.variant ?? 'outline'}
                onClick={secondaryAction.onClick}
              >
                {secondaryAction.label}
              </Button>
            )}
            {onRetry && !primaryAction && (
              <Button variant="outline" onClick={onRetry}>
                {retryLabel ?? t('common.retry', 'Retry')}
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
