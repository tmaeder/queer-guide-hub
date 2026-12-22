import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Trash2, X } from '@/components/icons';
import {
  useAlbumShares,
  type AlbumContext,
  type AlbumVisibility,
  type PhotoAlbum,
} from '@/hooks/usePhotoAlbums';

type Option = { value: AlbumVisibility; key: string; text: string };
const PRIVATE: Option = {
  value: 'private',
  key: 'settings.photos.folders.private',
  text: 'Only me and people I share it with',
};
const OPTIONS: Record<AlbumContext, Option[]> = {
  profile: [
    PRIVATE,
    { value: 'friends', key: 'settings.photos.folders.friends', text: 'Friends' },
    { value: 'members', key: 'settings.photos.folders.members', text: 'All members' },
  ],
  dating: [
    PRIVATE,
    { value: 'matches', key: 'settings.photos.folders.matches', text: 'My matches' },
    { value: 'members', key: 'settings.photos.folders.datingMembers', text: 'All dating members' },
  ],
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editing an existing folder; omitted = create. */
  album?: PhotoAlbum;
  context?: AlbumContext;
  onSave: (values: { name: string; visibility: AlbumVisibility }) => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
}

/** Create or edit a picture folder: name, audience, and who it is unlocked for. */
export function PhotoFolderDialog({
  open,
  onOpenChange,
  album,
  context = 'profile',
  onSave,
  onDelete,
}: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState(album?.name ?? '');
  const [visibility, setVisibility] = useState<AlbumVisibility>(album?.visibility ?? 'private');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSave({ name, visibility });
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {album
              ? t('settings.photos.folders.edit', { defaultValue: 'Folder settings' })
              : t('settings.photos.folders.new', { defaultValue: 'New folder' })}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="folder-name">
              {t('settings.photos.folders.name', { defaultValue: 'Name' })}
            </Label>
            <Input
              id="folder-name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="folder-visibility">
              {t('settings.photos.folders.whoSees', { defaultValue: 'Who can see it' })}
            </Label>
            <Select value={visibility} onValueChange={(v) => setVisibility(v as AlbumVisibility)}>
              <SelectTrigger id="folder-visibility">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPTIONS[context].map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {t(o.key, { defaultValue: o.text })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {album && <FolderShares albumId={album.id} />}

          <div className="flex items-center justify-between gap-2">
            {album && onDelete ? (
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={async () => {
                  if (
                    window.confirm(
                      t('settings.photos.folders.confirmDelete', {
                        defaultValue: 'Delete this folder and all photos in it?',
                      }),
                    )
                  ) {
                    await onDelete();
                    onOpenChange(false);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                {t('settings.photos.folders.delete', { defaultValue: 'Delete folder' })}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button onClick={save} disabled={saving || !name.trim()}>
                {t('common.save', 'Save')}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FolderShares({ albumId }: { albumId: string }) {
  const { t } = useTranslation();
  const { shares, addShare, removeShare } = useAlbumShares(albumId);
  const [handle, setHandle] = useState('');

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="folder-share">
        {t('settings.photos.folders.shareWith', { defaultValue: 'Also share with' })}
      </Label>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!handle.trim()) return;
          await addShare.mutateAsync(handle).then(
            () => setHandle(''),
            () => {},
          );
        }}
      >
        <Input
          id="folder-share"
          placeholder={t('settings.photos.folders.usernamePlaceholder', {
            defaultValue: '@username',
          })}
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={addShare.isPending || !handle.trim()}>
          {t('settings.photos.folders.unlock', { defaultValue: 'Share' })}
        </Button>
      </form>
      {shares.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {shares.map((s) => (
            <li
              key={s.grantee_id}
              className="inline-flex items-center gap-1 rounded-badge bg-muted py-1 pl-2.5 pr-1 text-xs font-bold"
            >
              {s.username ? `@${s.username}` : (s.display_name ?? 'Member')}
              <button
                type="button"
                className="rounded-badge p-1 hover:bg-surface-container-high"
                aria-label={t('settings.photos.folders.revoke', {
                  defaultValue: 'Take back access for {{name}}',
                  name: s.username ?? s.display_name ?? 'member',
                })}
                onClick={() => removeShare.mutate(s.grantee_id)}
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
