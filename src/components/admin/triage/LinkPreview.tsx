import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useLinkPreview } from '@/hooks/useLinkPreview';
import { socialProfile } from './socialProfile';

/**
 * A link under review plus what is behind it. Social profiles show platform and
 * handle straight from the URL. Other pages load title, description and image on
 * request ("Preview"), so a review list never fetches pages nobody looks at.
 */
export function LinkPreview({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  const social = socialProfile(url);
  if (social) {
    return (
      <span className="text-xs text-muted-foreground">
        {social.platform}
        {social.handle ? ` · ${social.handle}` : ' profile'}
      </span>
    );
  }
  if (!open) {
    return (
      <Button
        size="sm"
        variant="ghost"
        className="h-auto px-1 py-0 text-xs"
        onClick={() => setOpen(true)}
      >
        Preview
      </Button>
    );
  }
  return <PagePreview url={url} />;
}

/** Mounted only after "Preview" is clicked, so a plain link needs no query client. */
function PagePreview({ url }: { url: string }) {
  const preview = useLinkPreview(url, true);
  if (preview.isPending) {
    return (
      <span role="status" className="block text-xs text-muted-foreground">
        Loading preview…
      </span>
    );
  }
  if (preview.isError) {
    return (
      <span role="alert" className="block text-xs text-muted-foreground">
        No preview: {preview.error.message}
      </span>
    );
  }
  const { title, description, image, finalUrl } = preview.data;
  const host = URL.canParse(finalUrl) ? new URL(finalUrl).hostname.replace(/^www\./, '') : '';
  return (
    <span className="mt-1 flex max-w-md gap-2 rounded-element bg-muted p-2">
      {image && (
        <img
          src={image}
          alt=""
          loading="lazy"
          className="h-auto w-auto max-h-16 max-w-20 shrink-0 self-start rounded-badge"
        />
      )}
      <span className="min-w-0 break-words text-xs">
        <span className="block font-semibold">{title || 'Untitled page'}</span>
        {description && (
          <span className="line-clamp-2 block text-muted-foreground">{description}</span>
        )}
        {host && <span className="block text-muted-foreground">{host}</span>}
      </span>
    </span>
  );
}
