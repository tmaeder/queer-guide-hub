import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Plus, Users } from '@/components/icons';
import { GroupImageUpload } from './GroupImageUpload';
import { TagSelector } from '@/components/tags/TagSelector';

interface CreateGroupDialogProps {
  onCreateGroup: (data: {
    name: string;
    description?: string;
    isPrivate?: boolean;
    imageUrl?: string;
    rules?: string;
    tags?: string[];
  }) => void;
  isCreating?: boolean;
  /** Controlled open state. When provided, the parent owns visibility. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Hide the built-in t('groups.create', 'Create Group') trigger (for external/empty-state openers). */
  hideTrigger?: boolean;
}
export const CreateGroupDialog = ({
  onCreateGroup,
  isCreating,
  open: openProp,
  onOpenChange,
  hideTrigger = false,
}: CreateGroupDialogProps) => {
  const [openInternal, setOpenInternal] = useState(false);
  const { t } = useTranslation();
  const open = openProp ?? openInternal;
  const setOpen = (next: boolean) => {
    onOpenChange?.(next);
    if (openProp === undefined) setOpenInternal(next);
  };
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    isPrivate: false,
    imageUrl: '',
    rules: '',
    tags: [] as string[],
  });
  const [groupImages, setGroupImages] = useState<string[]>([]);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;
    onCreateGroup({
      name: formData.name.trim(),
      description: formData.description.trim() || undefined,
      isPrivate: formData.isPrivate,
      imageUrl: groupImages.length > 0 ? groupImages[0] : formData.imageUrl.trim() || undefined,
      rules: formData.rules.trim() || undefined,
      tags: formData.tags,
    });

    // Reset form and close dialog
    setFormData({
      name: '',
      description: '',
      isPrivate: false,
      imageUrl: '',
      rules: '',
      tags: [],
    });
    setGroupImages([]);
    setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button>
            <Plus size={16} className="mr-2" />
            {t('groups.create', 'Create Group')}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <span className="flex items-center gap-2">
              <Users size={20} />
              {t('groups.form.createNew', 'Create new group')}
            </span>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">{t('groups.form.name', 'Group name *')}</Label>
            <Input
              id="name"
              value={formData.name}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  name: e.target.value,
                }))
              }
              placeholder={t('groups.form.namePlaceholder', 'Enter group name')}
              required
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="description">{t('groups.form.description', 'Description')}</Label>
            <Textarea
              id="description"
              value={formData.description}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  description: e.target.value,
                }))
              }
              placeholder={t('groups.form.descriptionPlaceholder', "What's this group about?")}
              rows={3}
            />
          </div>

          <GroupImageUpload
            currentImages={groupImages}
            onImagesChange={setGroupImages}
            maxImages={1}
          />

          <div className="flex flex-col gap-2">
            <Label htmlFor="imageUrl">{t('groups.form.imageUrl', 'Or image URL')}</Label>
            <Input
              id="imageUrl"
              value={formData.imageUrl}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  imageUrl: e.target.value,
                }))
              }
              placeholder="https://example.com/image.jpg"
              type="url"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="rules">{t('groups.rules', 'Group Rules')}</Label>
            <Textarea
              id="rules"
              value={formData.rules}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  rules: e.target.value,
                }))
              }
              placeholder={t('groups.form.rulesPlaceholder', 'Guidelines for group members')}
              rows={3}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="tags">{t('tagSelector.label', 'Tags')}</Label>
            <TagSelector
              selectedTags={formData.tags}
              onTagsChange={(tags) =>
                setFormData((prev) => ({
                  ...prev,
                  tags,
                }))
              }
              placeholder={t(
                'groups.form.tagsPlaceholder',
                'Add tags to help others find your group...',
              )}
              maxTags={5}
              allowCustomTags={true}
            />
          </div>

          <div className="flex items-center justify-between p-4">
            <div>
              <Label htmlFor="private">{t('groups.form.private', 'Private group')}</Label>
              <span className="text-xs text-muted-foreground block">
                Only invited members can see and join
              </span>
            </div>
            <Switch
              id="private"
              checked={formData.isPrivate}
              onCheckedChange={(checked) =>
                setFormData((prev) => ({
                  ...prev,
                  isPrivate: checked,
                }))
              }
            />
          </div>

          <div className="flex gap-4 pt-4">
            <Button type="button" variant="soft" onClick={() => setOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={!formData.name.trim() || isCreating}>
              {isCreating
                ? t('groups.form.creating', 'Creating...')
                : t('groups.create', 'Create Group')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
