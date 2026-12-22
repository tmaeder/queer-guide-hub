import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Camera, Images } from '@/components/icons';
import { useAdminRoles } from '@/hooks/useAdminRoles';

// Loaded on open, so visitors never download the editor.
const TagPhotoEditor = lazy(() =>
  import('@/components/admin/TagPhotoEditor').then((m) => ({ default: m.TagPhotoEditor })),
);

interface TagPhotoAdminButtonProps {
  tagId: string;
  tagName: string;
  tagSlug: string;
  hasPhoto: boolean;
}

/**
 * Admin-only "Add photo" / "Edit photo" control on a glossary page. Opens the
 * same editor as the CMS Photo tab, in place, so fixing a photo does not mean
 * finding the tag in the CMS first.
 */
export function TagPhotoAdminButton({ tagId, tagName, tagSlug, hasPhoto }: TagPhotoAdminButtonProps) {
  const { isAdmin, loading } = useAdminRoles();
  const [open, setOpen] = useState(false);
  if (loading || !isAdmin) return null;

  const label = hasPhoto ? 'Edit photo' : 'Add photo';

  return (
    <>
      <Button variant="outline" size="sm" asChild>
        <Link to={`/admin/media?${new URLSearchParams({ tag: tagSlug })}`}>
          <Images className="size-4" aria-hidden />
          Tagged media
        </Link>
      </Button>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Camera className="size-4" aria-hidden />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {label}: {tagName}
            </DialogTitle>
            <DialogDescription>
              Shown on this glossary page. Needs alt text, a licence and a credit.
            </DialogDescription>
          </DialogHeader>
          {open && (
            <ErrorBoundary section="tag-photo-editor" fallback={<p>Editor failed to load.</p>}>
              <Suspense fallback={<TrackLoader size={22} label="Loading editor" />}>
                <TagPhotoEditor tagId={tagId} onDone={() => setOpen(false)} />
              </Suspense>
            </ErrorBoundary>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
