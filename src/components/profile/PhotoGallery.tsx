import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { TrackLoader } from '@/components/transit/TrackLoader';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Plus,
  Upload,
  X,
  Edit3,
  Trash2,
  Camera,
  ImageIcon,
  ZoomIn,
  Folder,
  FolderPlus,
  Settings2,
  Lock,
  Users,
} from '@/components/icons';
import { useUserPhotos } from '@/hooks/useUserPhotos';
import { usePhotoAlbums, type AlbumContext, type PhotoAlbum } from '@/hooks/usePhotoAlbums';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { MemberPhotoImg } from '@/components/people/MemberPhotoImg';
import { tagAvatarUrl } from '@/lib/avatarLabels';
import type { SelfLabel } from '@/lib/atprotoModeration';
import { PhotoFolderDialog } from './PhotoFolderDialog';
import { MAX_SOURCE_BYTES, preparePhotoFile } from '@/lib/imageCrop';

interface PhotoGalleryProps {
  userId: string;
  isOwnProfile: boolean;
  /** Render nothing for visitors when there are no photos. */
  hideWhenEmpty?: boolean;
  /**
   * 'dating' shows only the member's dating folders (18+ access rules, see
   * 99991797924241). There are no loose photos there: every photo is in a folder.
   */
  context?: AlbumContext;
}

export function PhotoGallery({
  userId,
  isOwnProfile,
  hideWhenEmpty,
  context = 'profile',
}: PhotoGalleryProps) {
  const dating = context === 'dating';
  const { t } = useTranslation();
  const {
    photos: allPhotos,
    isLoading,
    uploadPhoto,
    deletePhoto,
    updateCaption,
    movePhoto,
    getSignedPhotoUrl,
  } = useUserPhotos(userId);
  const { albums, createAlbum, updateAlbum, deleteAlbum } = usePhotoAlbums(userId, context);
  // null = photos in no folder.
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folderDialog, setFolderDialog] = useState<{ album?: PhotoAlbum } | null>(null);
  const currentFolder = albums.find((a) => a.id === folderId);
  // A folder that vanished (deleted, or access taken back) falls back to the
  // unfiled photos (dating: the first folder) instead of an empty grid.
  const activeFolderId = currentFolder ? folderId : dating ? (albums[0]?.id ?? null) : null;
  const activeFolder = albums.find((a) => a.id === activeFolderId);
  // Memoised: `photos` drives the signed-URL effect, and a fresh array each
  // render re-ran it (and its setState) forever.
  const photos = useMemo(
    () =>
      dating && !activeFolderId
        ? []
        : allPhotos?.filter((p) => (p.album_id ?? null) === activeFolderId),
    [allPhotos, activeFolderId, dating],
  );
  // Photos this gallery can show at all: loose ones (profile only) plus those
  // in this context's folders. Photos in the other context's folders don't count.
  const shownCount =
    allPhotos?.filter((p) => (p.album_id ? albums.some((a) => a.id === p.album_id) : !dating))
      .length ?? 0;
  const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const preparationId = useRef(0);
  const [caption, setCaption] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingCaption, setEditingCaption] = useState<string | null>(null);
  const [editCaptionText, setEditCaptionText] = useState('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  // Derive preview URL directly from the File. `URL.createObjectURL` only
  // ever returns a `blob:` URL, but CodeQL's xss-through-dom analysis can't
  // see that — so we add an explicit allowlist guard on the protocol. The
  // `new URL(...)` constructor + `.protocol` check is the pattern CodeQL
  // recognizes as a sanitizer (closes alert #513 / #518).
  const previewUrl = useMemo<string | null>(() => {
    if (!selectedFile) return null;
    const raw = URL.createObjectURL(selectedFile);
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'blob:') {
        URL.revokeObjectURL(raw);
        return null;
      }
      return parsed.href;
    } catch {
      URL.revokeObjectURL(raw);
      return null;
    }
  }, [selectedFile]);
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    let isMounted = true;
    const loadUrls = async () => {
      const entries = await Promise.all(
        (photos || []).map(async (p) => {
          const url = await getSignedPhotoUrl(p.storage_path, 3600);
          return [p.storage_path, url || ''] as const;
        }),
      );
      if (isMounted) {
        const map: Record<string, string> = {};
        entries.forEach(([k, v]) => {
          if (v) map[k] = v;
        });
        setSignedUrls(map);
      }
    };
    loadUrls();
    return () => {
      isMounted = false;
    };
  }, [photos, getSignedPhotoUrl]);

  const protectVisitorPhoto = (event: React.SyntheticEvent) => {
    if (!isOwnProfile && event.target instanceof HTMLImageElement) event.preventDefault();
  };

  const changeUploadOpen = (open: boolean) => {
    if (!open) {
      preparationId.current += 1;
      setSelectedFile(null);
      setPreparingPhoto(false);
      setFileError(null);
      setCaption('');
    }
    setUploadOpen(open);
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const currentPreparation = ++preparationId.current;
    setSelectedFile(null);
    setFileError(null);
    setPreparingPhoto(false);
    if (!file) return;
    if (file.size > MAX_SOURCE_BYTES) {
      setFileError(t('settings.avatar.tooLarge', { defaultValue: 'Image too large (max 15 MB).' }));
      return;
    }
    setPreparingPhoto(true);
    try {
      const prepared = await preparePhotoFile(file);
      if (currentPreparation !== preparationId.current) return;
      if (ALLOWED_IMAGE_MIME_TYPES.has(prepared.type)) {
        setSelectedFile(prepared);
      } else {
        setFileError(t('settings.avatar.notImage', { defaultValue: 'That file is not an image.' }));
      }
    } catch {
      if (currentPreparation === preparationId.current) {
        setFileError(
          t('submission.errors.unreadableFile', {
            defaultValue: "We couldn't read this file. It may be corrupted. Try a different file.",
          }),
        );
      }
    } finally {
      if (currentPreparation === preparationId.current) setPreparingPhoto(false);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;

    try {
      await uploadPhoto.mutateAsync({ file: selectedFile, caption, albumId: activeFolderId });
      changeUploadOpen(false);
    } catch (error) {
      console.error('Upload error:', error);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    if (
      window.confirm(
        t('settings.photos.confirmDelete', {
          defaultValue: 'Are you sure you want to delete this photo?',
        }),
      )
    ) {
      await deletePhoto.mutateAsync(photoId);
    }
  };

  const handleEditCaption = (photoId: string, currentCaption: string) => {
    setEditingCaption(photoId);
    setEditCaptionText(currentCaption || '');
  };

  const handleSaveCaption = async (photoId: string) => {
    await updateCaption.mutateAsync({ photoId, caption: editCaptionText });
    setEditingCaption(null);
    setEditCaptionText('');
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div
            className="h-32"
            role="status"
            aria-label={t('settings.photos.loading', { defaultValue: 'Loading photos' })}
          />
        </CardContent>
      </Card>
    );
  }

  if (hideWhenEmpty && !isOwnProfile && shownCount === 0) return null;

  return (
    <Card onContextMenu={protectVisitorPhoto} onDragStart={protectVisitorPhoto}>
      <CardContent className="flex flex-col gap-4 p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Camera className="h-5 w-5 text-muted-foreground" />
            <h3 className="text-lg font-semibold leading-none tracking-tight">
              {dating
                ? t('settings.photos.datingTitle', { defaultValue: 'Photo folders' })
                : t('settings.photos.title', { defaultValue: 'Photos' })}
            </h3>
            {photos && photos.length > 0 && <Badge variant="secondary">{photos.length}</Badge>}
          </div>
          {isOwnProfile && (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setFolderDialog({})}>
                <FolderPlus className="h-4 w-4" />
                {t('settings.photos.folders.new', { defaultValue: 'New folder' })}
              </Button>
              <Dialog open={uploadOpen} onOpenChange={changeUploadOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" variant="outline" disabled={dating && !activeFolderId}>
                    <Plus className="h-4 w-4" />
                    {t('settings.photos.add', { defaultValue: 'Add photo' })}
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>
                      {t('settings.photos.uploadTitle', { defaultValue: 'Upload Photo' })}
                    </DialogTitle>
                  </DialogHeader>
                  <div className="flex flex-col gap-4">
                    <div>
                      <Label htmlFor="photo-upload">
                        {t('settings.photos.choose', { defaultValue: 'Choose Photo' })}
                      </Label>
                      <div className="mt-2">
                        <Input
                          id="photo-upload"
                          type="file"
                          accept="image/*"
                          onChange={handleFileSelect}
                          disabled={preparingPhoto || uploadPhoto.isPending}
                        />
                      </div>
                    </div>

                    {preparingPhoto && (
                      <p role="status">
                        {t('settings.photos.preparing', { defaultValue: 'Preparing photo…' })}
                      </p>
                    )}
                    {fileError && (
                      <p role="alert" className="text-sm text-destructive">
                        {fileError}
                      </p>
                    )}

                    {selectedFile && (
                      <div className="flex flex-col gap-4">
                        <div className="relative">
                          {previewUrl && (
                            <img
                              src={previewUrl}
                              alt={t('settings.photos.previewAlt', { defaultValue: 'Preview' })}
                              className="mx-auto max-w-full h-auto max-h-80 object-contain rounded-element"
                            />
                          )}
                        </div>

                        <div>
                          <Label htmlFor="caption">
                            {t('settings.photos.caption', { defaultValue: 'Caption (optional)' })}
                          </Label>
                          <Textarea
                            id="caption"
                            value={caption}
                            onChange={(e) => setCaption(e.target.value)}
                            placeholder={t('settings.photos.captionPlaceholder', {
                              defaultValue: 'Add a caption to your photo...',
                            })}
                            className="mt-1"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => changeUploadOpen(false)}>
                        {t('common.cancel', 'Cancel')}
                      </Button>
                      <Button
                        onClick={handleUpload}
                        disabled={preparingPhoto || !selectedFile || uploadPhoto.isPending}
                      >
                        {uploadPhoto.isPending ? (
                          <TrackLoader size={16} className="mr-2" />
                        ) : (
                          <Upload className="w-4 h-4 mr-2" />
                        )}
                        {t('settings.photos.upload', { defaultValue: 'Upload' })}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          )}
        </div>

        {albums.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {!dating && (
              <ToggleChip
                pressed={activeFolderId === null}
                onPressedChange={() => setFolderId(null)}
              >
                {t('settings.photos.folders.unfiled', { defaultValue: 'Photos' })}
              </ToggleChip>
            )}
            {albums.map((a) => (
              <ToggleChip
                key={a.id}
                pressed={activeFolderId === a.id}
                onPressedChange={() => setFolderId(a.id)}
                icon={
                  isOwnProfile && a.visibility !== 'members' ? (
                    a.visibility === 'private' ? (
                      <Lock className="h-3 w-3" aria-hidden />
                    ) : (
                      <Users className="h-3 w-3" aria-hidden />
                    )
                  ) : (
                    <Folder className="h-3 w-3" aria-hidden />
                  )
                }
              >
                {a.name}
              </ToggleChip>
            ))}
            {isOwnProfile && activeFolder && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setFolderDialog({ album: activeFolder })}
              >
                <Settings2 className="h-4 w-4" />
                {t('settings.photos.folders.edit', { defaultValue: 'Folder settings' })}
              </Button>
            )}
          </div>
        )}

        {folderDialog && (
          <PhotoFolderDialog
            key={folderDialog.album?.id ?? 'new'}
            open
            onOpenChange={(open) => !open && setFolderDialog(null)}
            album={folderDialog.album}
            context={context}
            onSave={async (values) => {
              if (folderDialog.album) {
                await updateAlbum.mutateAsync({ id: folderDialog.album.id, ...values });
              } else {
                setFolderId(await createAlbum.mutateAsync(values));
              }
            }}
            onDelete={
              folderDialog.album
                ? async () => {
                    await deleteAlbum.mutateAsync(folderDialog.album!.id);
                    setFolderId(null);
                  }
                : undefined
            }
          />
        )}

        {!photos || photos.length === 0 ? (
          <div className="flex items-center gap-4 rounded-element bg-muted p-4">
            <ImageIcon className="h-8 w-8 shrink-0 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {isOwnProfile
                ? dating
                  ? activeFolderId
                    ? t('settings.photos.empty', { defaultValue: 'No photos yet.' })
                    : t('settings.photos.datingEmptyOwn', {
                        defaultValue:
                          'Create a folder for photos you only want dating members to see. You choose who sees each folder.',
                      })
                  : t('settings.photos.emptyOwn', {
                      defaultValue: 'No photos yet. They show on your profile beside your avatar.',
                    })
                : t('settings.photos.empty', { defaultValue: 'No photos yet.' })}
            </p>
          </div>
        ) : (
          <div ref={packPhotoGrid} className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {photos.map((photo) => (
              <div key={photo.id} className="relative group">
                <button
                  type="button"
                  className="relative aspect-square overflow-hidden rounded-element bg-muted has-[img]:aspect-auto has-[img]:bg-transparent cursor-pointer w-full p-0 border-0 block"
                  aria-label={
                    photo.caption || t('settings.photos.open', { defaultValue: 'Open photo' })
                  }
                  onClick={async () => {
                    const existing = signedUrls[photo.storage_path];
                    if (existing && isOwnProfile) {
                      setSelectedImage(existing);
                    } else {
                      const url = await getSignedPhotoUrl(photo.storage_path, 3600);
                      if (url) setSelectedImage(url);
                    }
                  }}
                >
                  {signedUrls[photo.storage_path] && (
                    <MemberPhotoImg
                      // Carries the photo-check labels so each viewer's
                      // content settings blur or hide it, like profile pictures.
                      src={tagAvatarUrl(signedUrls[photo.storage_path], {
                        labels: (photo.content_labels ?? []) as SelfLabel[],
                      })}
                      alt={
                        photo.caption ||
                        t('settings.photos.photoAlt', { defaultValue: 'User photo' })
                      }
                      className="w-full h-auto max-h-80 object-contain"
                      fallback={
                        <span className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-muted-foreground">
                          {t('settings.photos.hiddenByFilter', {
                            defaultValue: 'Hidden by your content settings',
                          })}
                        </span>
                      }
                    />
                  )}
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                    <ZoomIn className="w-6 h-6 text-primary-foreground" />
                  </div>
                </button>

                {photo.caption && (
                  <div className="mt-2 text-sm text-muted-foreground line-clamp-2">
                    {editingCaption === photo.id ? (
                      <div className="flex flex-col gap-2">
                        <Textarea
                          value={editCaptionText}
                          onChange={(e) => setEditCaptionText(e.target.value)}
                          className="text-xs"
                          rows={2}
                        />
                        <div className="flex gap-2">
                          <Button size="sm" onClick={() => handleSaveCaption(photo.id)}>
                            {t('common.save', 'Save')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingCaption(null)}
                          >
                            {t('common.cancel', 'Cancel')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      photo.caption
                    )}
                  </div>
                )}

                {isOwnProfile && (
                  <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-8 w-8 p-0"
                        onClick={() => handleEditCaption(photo.id, photo.caption || '')}
                      >
                        <Edit3 className="w-3 h-3" />
                      </Button>
                      {albums.length > (dating ? 1 : 0) && (
                        <Select
                          value={photo.album_id ?? 'none'}
                          onValueChange={(v) =>
                            movePhoto.mutate({
                              photoId: photo.id,
                              albumId: v === 'none' ? null : v,
                            })
                          }
                        >
                          <SelectTrigger
                            className="h-8 w-8 justify-center p-0 [&>svg:last-child]:hidden"
                            aria-label={t('settings.photos.folders.move', {
                              defaultValue: 'Move to folder',
                            })}
                          >
                            <Folder className="h-3 w-3" />
                          </SelectTrigger>
                          <SelectContent>
                            {!dating && (
                              <SelectItem value="none">
                                {t('settings.photos.folders.unfiled', { defaultValue: 'Photos' })}
                              </SelectItem>
                            )}
                            {albums.map((a) => (
                              <SelectItem key={a.id} value={a.id}>
                                {a.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-8 w-8 p-0"
                        onClick={() => handleDeletePhoto(photo.id)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Image Lightbox */}
        {selectedImage && (
          <Dialog open={!!selectedImage} onOpenChange={() => setSelectedImage(null)}>
            <DialogContent
              className="max-w-4xl"
              onContextMenu={protectVisitorPhoto}
              onDragStart={protectVisitorPhoto}
            >
              <div className="relative">
                <img src={selectedImage} alt="" className="w-full max-h-[80vh] object-contain" />
                <Button
                  className="absolute top-2 right-2"
                  variant="secondary"
                  size="icon"
                  onClick={() => setSelectedImage(null)}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  );
}
