import { useId, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { ImageUpload } from '@/components/ui/image-upload';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { ImageCredit } from '@/components/ui/ImageCredit';
import {
  STOCK_PHOTO_SOURCES,
  TAG_PHOTO_SOURCES,
  tagPhotoErrorMessage,
  useSaveTagPhoto,
  useTagPhoto,
  useTagPhotoProposalCount,
  type TagPhoto,
} from '@/hooks/useTagPhoto';
import {
  TAG_PHOTO_QUEUE_PATH,
  draftFrom,
  missingPhotoFields,
  type TagPhotoDraft as Draft,
} from '@/lib/tagPhoto';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';

interface TagPhotoEditorProps {
  tagId: string;
  /** Called after a successful save or removal. */
  onDone?: () => void;
}

/**
 * Set, change or remove the photo on a glossary entry. Used in the CMS tag
 * editor's Photo tab and in the "Edit photo" dialog on the public tag page,
 * so the two cannot disagree about the rules.
 */
export function TagPhotoEditor({ tagId, onDone }: TagPhotoEditorProps) {
  const { data: photo, isLoading } = useTagPhoto(tagId);
  if (isLoading) return <AdminTextSkeleton />;
  if (!photo) return <p className="text-sm text-muted-foreground">Tag not found.</p>;
  // Keyed on the stored values, so a save (or another editor's change) resets
  // the form to what is now in the database.
  return (
    <TagPhotoForm
      key={JSON.stringify(draftFrom(photo))}
      tagId={tagId}
      photo={photo}
      onDone={onDone}
    />
  );
}

function TagPhotoForm({
  tagId,
  photo,
  onDone,
}: {
  tagId: string;
  photo: TagPhoto;
  onDone?: () => void;
}) {
  const { data: proposals = 0 } = useTagPhotoProposalCount(tagId);
  const save = useSaveTagPhoto(tagId);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(photo));
  const [uploadedUrl, setUploadedUrl] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const formId = useId();

  const isAdult = Boolean(photo.is_adult);
  const isRestricted = isAdult || Boolean(photo.is_sensitive);
  const stockBlocked = isRestricted && STOCK_PHOTO_SOURCES.has(draft.source);
  const missing = missingPhotoFields(draft);
  const hasPhoto = Boolean(photo.image_url);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftFrom(photo));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const handleSave = async () => {
    try {
      await save.mutateAsync({
        url: draft.url.trim(),
        alt: draft.alt,
        source: draft.source,
        license: draft.license,
        attribution: draft.attribution,
        explicit: isAdult && draft.explicit,
      });
      toast.success(hasPhoto ? 'Photo updated' : 'Photo added');
      onDone?.();
    } catch (error) {
      toast.error(tagPhotoErrorMessage(error));
    }
  };

  const handleRemove = async () => {
    setConfirmRemove(false);
    try {
      await save.mutateAsync({ url: null });
      toast.success('Photo removed');
      onDone?.();
    } catch (error) {
      toast.error(tagPhotoErrorMessage(error));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        {hasPhoto ? (
          <figure className="m-0 min-w-0 max-w-full space-y-1">
            <img
              src={photo.image_url!}
              alt={photo.image_alt ?? ''}
              className="h-auto max-h-32 max-w-full rounded-element"
            />
            <figcaption className="min-w-0 break-words">
              <ImageCredit
                attribution={photo.image_attribution}
                license={photo.image_license}
                source={photo.image_source}
              />
            </figcaption>
          </figure>
        ) : (
          <AdminEmpty noun="photo" />
        )}

        <div className="min-w-0 flex-[1_1_12rem]">
          <ImageUpload
            id={`${formId}-upload`}
            label={hasPhoto ? 'Upload a new photo' : 'Upload a photo'}
            alt={draft.alt}
            value={uploadedUrl === draft.url ? uploadedUrl : undefined}
            onValueChange={(url) => {
              setUploadedUrl(url);
              set('url', url);
            }}
          />
        </div>
      </div>
      {proposals > 0 && (
        <p className="text-sm">
          {proposals === 1 ? '1 suggested photo' : `${proposals} suggested photos`} waiting for
          review.{' '}
          <Link to={TAG_PHOTO_QUEUE_PATH} className="underline">
            Review suggestions
          </Link>
        </p>
      )}

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor={`${formId}-url`}>Or paste a photo address</Label>
          <Input
            id={`${formId}-url`}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={draft.url}
            onChange={(e) => set('url', e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${formId}-alt`}>Alt text (required)</Label>
          <Input
            id={`${formId}-alt`}
            value={draft.alt}
            onChange={(e) => set('alt', e.target.value)}
            aria-describedby={`${formId}-alt-help`}
          />
          <p id={`${formId}-alt-help`} className="text-xs text-muted-foreground">
            Describe what the photo shows for people who cannot see it.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`${formId}-source`}>Source</Label>
            <Select value={draft.source} onValueChange={(v) => set('source', v)}>
              <SelectTrigger id={`${formId}-source`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TAG_PHOTO_SOURCES.map((s) => (
                  <SelectItem
                    key={s.value}
                    value={s.value}
                    disabled={isRestricted && STOCK_PHOTO_SOURCES.has(s.value)}
                  >
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${formId}-license`}>Licence (required)</Label>
            <Input
              id={`${formId}-license`}
              placeholder="e.g. CC BY-SA 4.0"
              value={draft.license}
              onChange={(e) => set('license', e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${formId}-attribution`}>Credit (required)</Label>
          <Input
            id={`${formId}-attribution`}
            placeholder="Photographer or owner"
            value={draft.attribution}
            onChange={(e) => set('attribution', e.target.value)}
          />
        </div>

        {isAdult && (
          <div className="flex items-start gap-2">
            <Checkbox
              id={`${formId}-explicit`}
              checked={draft.explicit}
              onCheckedChange={(v) => set('explicit', v === true)}
            />
            <Label htmlFor={`${formId}-explicit`} className="font-normal">
              The photo shows explicit sexual activity (shown only after age confirmation)
            </Label>
          </div>
        )}

        {stockBlocked && (
          <p className="text-sm text-destructive" role="alert">
            Pexels and Unsplash photos cannot illustrate an adult or sensitive term.
          </p>
        )}
        {dirty && missing.length > 0 && (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Still needed: {missing.join(', ')}.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={handleSave}
          disabled={!dirty || missing.length > 0 || stockBlocked || save.isPending}
          loading={save.isPending}
        >
          {hasPhoto ? 'Save photo' : 'Add photo'}
        </Button>
        {dirty && (
          <Button variant="outline" onClick={() => setDraft(draftFrom(photo))}>
            Discard changes
          </Button>
        )}
        {hasPhoto && (
          <Button
            variant="outline"
            onClick={() => setConfirmRemove(true)}
            disabled={save.isPending}
            className="ml-auto"
          >
            Remove photo
          </Button>
        )}
      </div>

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this photo?</AlertDialogTitle>
            <AlertDialogDescription>
              The page shows no photo afterwards, and no photo is added automatically. You can add
              one again here at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemove}>Remove photo</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
