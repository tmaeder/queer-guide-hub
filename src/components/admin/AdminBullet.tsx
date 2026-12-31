import { useLocation } from 'react-router';
import { ContentBullet } from '@/components/cms/ContentBullet';
import type { Track } from '@/components/transit/routeBulletMap';
import {
  adminNavSections,
  type AdminNavItem,
  type AdminNavSection,
} from '@/config/adminNavigation';

const tracks: Record<string, Track> = {
  cockpit: 'yellow',
  content: 'pink',
  marketing: 'green',
  data: 'blue',
  system: 'green',
  geography: 'green',
  'news-sources': 'blue',
  'news-authors': 'blue',
};

export function AdminBullet({
  item,
  section,
  size,
}: {
  item?: AdminNavItem;
  section?: AdminNavSection;
  size: number;
}) {
  const entry = item ?? section;
  if (!entry) return null;
  const contentId = item?.route.match(/^\/admin\/content\/([^/?]+)/)?.[1];
  return (
    <ContentBullet
      id={contentId ?? entry.id}
      icon={entry.icon}
      size={size}
      track={contentId ? undefined : (tracks[entry.id] ?? tracks[section?.id ?? ''])}
    />
  );
}

export function AdminTitleBullet() {
  const { pathname } = useLocation();
  for (const section of adminNavSections) {
    const item = section.items.find((entry) => entry.route.split('?')[0] === pathname);
    if (item) return <AdminBullet item={item} section={section} size={38} />;
  }
  return null;
}
