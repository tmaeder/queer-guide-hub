import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useSignedMediaUrl } from '@/hooks/useSignedMediaUrl';
import { sanitizeSvg } from '@/lib/sanitize';
import { useNavigate } from 'react-router';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Star, Flag, Image as ImageIcon, ImageOff } from '@/components/icons';
import { useState } from 'react';
import type { UnifiedMediaItem, ViewMode } from './types';
import { formatFileSize, getFileIcon, getOptimizationIcon, getThumbnailUrl } from './utils';

interface MediaGridProps {
  loading: boolean;
  items: UnifiedMediaItem[];
  viewMode: ViewMode;
  bulkMode: boolean;
  selectedItems: Set<string>;
  onToggleSelect: (id: string) => void;
  onStar: (item: UnifiedMediaItem) => void;
}

function ThumbImage({ item, size = 'full' }: { item: UnifiedMediaItem; size?: 'full' | 'sm' }) {
  const [erroredUrl, setErroredUrl] = useState('');
  const signed = useSignedMediaUrl(item);
  const url = getThumbnailUrl(item) || signed.url || '';

  // SVG data URIs — render inline. Scraped entities routinely carry a
  // data:image/svg+xml lazy-load placeholder in their image field, so this is
  // externally-influenceable content and MUST be sanitized before injection —
  // an unsanitized inline SVG here is stored XSS into an authenticated admin session.
  if (url.startsWith('data:image/svg+xml')) {
    try {
      let svgContent = '';
      if (url.includes(';base64,')) {
        svgContent = atob(url.split(';base64,')[1]);
      } else {
        const prefix = url.indexOf(',');
        svgContent = decodeURIComponent(url.slice(prefix + 1));
      }
      const sanitized = sanitizeSvg(svgContent);
      return (
        // eslint-disable-next-line react-hooks/error-boundaries -- inline SVG render guarded by try/catch with fallback below; deliberate.
        <div
          className="w-full h-full flex items-center justify-center bg-muted overflow-hidden [&>svg]:max-h-full [&>svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: sanitized }}
        />
      );
    } catch {
      // Fall through to placeholder
    }
  }

  if (erroredUrl === url || !url) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-muted">
        <ImageOff
          style={{ height: size === 'sm' ? 16 : 24, width: size === 'sm' ? 16 : 24 }}
          className="text-muted-foreground"
        />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={item.display_name}
      role="presentation"
      width={item.width || undefined}
      height={item.height || undefined}
      className={
        size === 'sm'
          ? 'h-auto max-h-full w-full rounded-element object-contain'
          : item.width && item.height
            ? 'block h-auto max-h-[65svh] w-full object-contain'
            : 'block h-auto max-h-[65svh] w-full object-contain aspect-[auto_4/3]'
      }
      loading="lazy"
      onError={() => setErroredUrl(url)}
    />
  );
}

/** Compact monochrome row of DAM governance badges: access tier, brand category, tag count. */
function GovernanceBadges({ item }: { item: UnifiedMediaItem }) {
  const showAccess = item.access_level && item.access_level !== 'public';
  const tagCount = item.tags?.length ?? 0;
  if (!showAccess && !item.brand_category && tagCount === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 mt-1">
      {showAccess && (
        <Badge variant="outline" className="text-2xs capitalize">
          {item.access_level}
        </Badge>
      )}
      {item.brand_category && (
        <Badge variant="secondary" className="text-2xs capitalize">
          {item.brand_category}
        </Badge>
      )}
      {tagCount > 0 && (
        <Badge variant="outline" className="text-2xs">
          {tagCount} tag{tagCount !== 1 ? 's' : ''}
        </Badge>
      )}
    </div>
  );
}

export function MediaGrid(props: MediaGridProps) {
  const { loading, items, viewMode, bulkMode, selectedItems, onToggleSelect, onStar } = props;
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <TrackLoader size={32} />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="p-12 text-center bg-muted">
        <ImageIcon size={48} style={{ margin: '0 auto 16px' }} className="text-muted-foreground" />
        <p className="text-muted-foreground">No media found.</p>
      </div>
    );
  }

  if (viewMode === 'grid') {
    return (
      <div
        ref={packPhotoGrid}
        className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
      >
        {items.map((item) => (
          <Card
            key={item.id}
            className="cursor-pointer group overflow-hidden photo-summary"
            onClick={() => navigate(`/admin/media/${item.id}`)}
          >
            <div className="relative aspect-square bg-muted has-[img]:aspect-auto has-[img]:bg-transparent">
              {item.mime_type.startsWith('image/') ? (
                <ThumbImage item={item} />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  {getFileIcon(item.mime_type, 24)}
                </div>
              )}
            </div>
            <CardContent className="p-2">
              <div className="mb-1 flex flex-wrap items-center gap-1">
                {bulkMode && (
                  <div
                    className="flex items-center"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    role="presentation"
                  >
                    <Checkbox
                      checked={selectedItems.has(item.id)}
                      onCheckedChange={() => onToggleSelect(item.id)}
                    />
                  </div>
                )}

                <div className="flex items-center gap-1 me-auto">
                  {item.is_flagged && <Flag size={12} />}
                  {getOptimizationIcon(item.optimization_status)}
                </div>
                <Button
                  aria-label="Star this asset"
                  aria-pressed={!!item.starred}
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStar(item);
                  }}
                >
                  <Star size={14} style={{ fill: item.starred ? 'currentColor' : 'none' }} />
                </Button>
                {item.usage_count > 0 && (
                  <Badge variant="secondary" className="text-2xs">
                    {item.usage_count} use{item.usage_count !== 1 ? 's' : ''}
                  </Badge>
                )}
              </div>

              <p className="text-xs truncate">{item.display_name}</p>
              <p className="text-xs text-muted-foreground">{formatFileSize(item.file_size)}</p>
              <GovernanceBadges item={item} />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  // List view
  return (
    <div className="divide-y divide-border bg-muted">
      {items.map((item) => (
        <div
          key={item.id}
          className="p-4 flex items-center gap-4 hover:bg-muted cursor-pointer"
          onClick={() => navigate(`/admin/media/${item.id}`)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigate(`/admin/media/${item.id}`);
            }
          }}
          role="button"
          tabIndex={0}
        >
          {bulkMode && (
            <div
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              role="presentation"
            >
              <Checkbox
                checked={selectedItems.has(item.id)}
                onCheckedChange={() => onToggleSelect(item.id)}
              />
            </div>
          )}

          <div className="flex size-12 shrink-0 items-center overflow-hidden">
            {item.mime_type.startsWith('image/') ? (
              <ThumbImage item={item} size="sm" />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                {getFileIcon(item.mime_type)}
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm truncate">{item.display_name}</p>
              {item.starred && <Star size={12} style={{ fill: 'currentColor' }} />}
              {item.is_flagged && <Flag size={12} />}
            </div>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span>{formatFileSize(item.file_size)}</span>
              {item.width && item.height && (
                <span>
                  {item.width}×{item.height}
                </span>
              )}
              <span>{new Date(item.created_at).toLocaleDateString()}</span>
            </div>
            <GovernanceBadges item={item} />
          </div>

          <div className="flex items-center gap-2">
            {item.usage_count > 0 && (
              <Badge variant="secondary" className="text-2xs">
                {item.usage_count}
              </Badge>
            )}
            {getOptimizationIcon(item.optimization_status)}
            <Button
              aria-label="Star this asset"
              aria-pressed={!!item.starred}
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0"
              onClick={(e) => {
                e.stopPropagation();
                onStar(item);
              }}
            >
              <Star size={14} style={{ fill: item.starred ? 'currentColor' : 'none' }} />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
