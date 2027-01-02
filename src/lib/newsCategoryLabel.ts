import type { TFunction } from 'i18next';

/** news_categories.slug → locale key. Unknown slugs keep the stored name. */
const KEYS: Record<string, string> = {
  'rights-legal': 'home.news.topic.rights',
  community: 'home.news.topic.community',
  'culture-arts': 'home.news.topic.culture',
  politics: 'pages.news.category.politics',
  'health-wellness': 'pages.news.category.health',
  sports: 'pages.news.category.sports',
  education: 'pages.news.category.education',
  technology: 'pages.news.category.technology',
  'business-economy': 'pages.news.category.business',
  international: 'pages.news.category.international',
};

export const newsCategoryLabel = (t: TFunction, slug: string, name: string): string =>
  KEYS[slug] ? t(KEYS[slug], name) : name;
