import { format } from 'date-fns';
import { useTranslation } from 'react-i18next';

export function IssueMasthead() {
  const { t } = useTranslation();
  const now = new Date();

  return (
    <header className="mb-4 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <h1 className="m-0 font-display text-display leading-tight md:text-hero">
          {t('header.intents.news.label', 'News')}
        </h1>
        <p className="m-0 mt-2 text-base leading-relaxed text-muted-foreground">
          {t('header.intents.news.subtitle', 'LGBTQ+ news from around the world')}
        </p>
      </div>
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {format(now, 'EEEE · MMMM d, yyyy')}
      </p>
    </header>
  );
}
