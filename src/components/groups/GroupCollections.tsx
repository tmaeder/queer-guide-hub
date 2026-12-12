import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderPlus, Plus, Trash2 } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  useCollectionItems,
  useCreateCollection,
  useGroupCollections,
  useRemoveCollectionItem,
  type GroupCollection,
} from '@/hooks/useGroupCollections';
import { cn } from '@/lib/utils';

interface GroupCollectionsProps {
  groupId: string;
  isMember: boolean;
  className?: string;
}

/**
 * Member-driven collections of saved venues / events / listings / trips
 * scoped to a group. Per Phase 7 follow-up. The "Add to collection" action
 * from entity cards lives in a separate component (CollectionPicker) and
 * pairs with useAddCollectionItem.
 */
export function GroupCollections({ groupId, isMember, className }: GroupCollectionsProps) {
  const { t } = useTranslation();
  const { data: collections = [], isLoading } = useGroupCollections(groupId);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Auto-select the first collection on load so the panel isn't empty.
  const selected = activeId
    ? (collections.find((c) => c.id === activeId) ?? collections[0] ?? null)
    : (collections[0] ?? null);

  if (isLoading) {
    return (
      <div
        className={cn('flex flex-col gap-4', className)}
        role="status"
        aria-label={t('groups.collections.loading', 'Loading collections')}
      >
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-40 w-full rounded-container" />
      </div>
    );
  }

  return (
    <section
      className={cn('flex flex-col gap-4', className)}
      aria-label={t('groups.collections.ariaLabel', 'Group collections')}
    >
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-lg font-semibold">{t('groups.collections.title', 'Collections')}</h3>
        {isMember && <NewCollectionDialog groupId={groupId} />}
      </div>

      {collections.length === 0 ? (
        <div className="rounded-container bg-surface-container p-6 text-center text-sm text-muted-foreground">
          {t('groups.collections.empty', 'No collections yet.')}
          {isMember &&
            ` ${t('groups.collections.emptyMemberHint', 'Create one to start saving venues, events, listings, and trips together.')}`}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[220px_1fr]">
          <ul className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible">
            {collections.map((c) => {
              const active = c.id === selected?.id;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setActiveId(c.id)}
                    className={cn(
                      'w-full rounded-element px-4 py-2 text-left text-sm whitespace-nowrap md:whitespace-normal bg-surface-container',
                      active
                        ? 'bg-foreground text-background'
                        : 'border-border bg-card text-foreground hover:bg-muted/40',
                    )}
                  >
                    {c.name}
                  </button>
                </li>
              );
            })}
          </ul>
          {selected && <CollectionItemsPanel collection={selected} isMember={isMember} />}
        </div>
      )}
    </section>
  );
}

function NewCollectionDialog({ groupId }: { groupId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const createMutation = useCreateCollection();

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || createMutation.isPending) return;
    await createMutation.mutateAsync({ groupId, name, description: description || undefined });
    setName('');
    setDescription('');
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" className="rounded-element">
          <FolderPlus className="h-4 w-4 mr-1" aria-hidden />
          {t('groups.collections.new', 'New collection')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{t('groups.collections.new', 'New collection')}</DialogTitle>
            <DialogDescription>
              {t(
                'groups.collections.dialogDescription',
                'A shared bucket for venues, events, listings, and trips this group cares about.',
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1">
              <Label htmlFor="collection-name">{t('groups.collections.nameLabel', 'Name')}</Label>
              <Input
                id="collection-name"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 80))}
                maxLength={80}
                placeholder={t('groups.collections.namePlaceholder', 'Weekend favorites')}
                autoFocus
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="collection-description">
                {t('groups.collections.descriptionLabel', 'Description (optional)')}
              </Label>
              <Textarea
                id="collection-description"
                value={description}
                onChange={(e) => setDescription(e.target.value.slice(0, 400))}
                maxLength={400}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" loading={createMutation.isPending} disabled={!name.trim()}>
              {t('common.create', 'Create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CollectionItemsPanel({
  collection,
  isMember,
}: {
  collection: GroupCollection;
  isMember: boolean;
}) {
  const { t } = useTranslation();
  const { data: items = [], isLoading } = useCollectionItems(collection.id);
  const removeMutation = useRemoveCollectionItem(collection.id);

  return (
    <div className="rounded-container bg-card p-4">
      <header className="mb-4">
        <h4 className="text-base font-semibold text-foreground">{collection.name}</h4>
        {collection.description && (
          <p className="mt-1 text-13 text-muted-foreground">{collection.description}</p>
        )}
      </header>

      {isLoading ? (
        <div
          className="flex flex-col gap-2"
          role="status"
          aria-label={t('groups.collections.loadingItems', 'Loading collection items')}
        >
          <Skeleton className="h-12 w-full rounded-element" />
          <Skeleton className="h-12 w-full rounded-element" />
        </div>
      ) : items.length === 0 ? (
        <p className="text-13 text-muted-foreground">
          {t('groups.collections.itemsEmpty', 'No items yet.')}
          {isMember &&
            ` ${t('groups.collections.itemsEmptyMemberHint', 'Use the "Add to group collection" action on any venue, event, listing or trip.')}`}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((it) => (
            <li
              key={it.id}
              className="flex items-center justify-between gap-2 rounded-element bg-surface-container px-4 py-2 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-foreground capitalize">{it.item_type}</p>
                <p className="truncate text-13 text-muted-foreground tabular-nums">
                  {it.item_id}
                  {it.note && <span className="text-muted-foreground"> · {it.note}</span>}
                </p>
              </div>
              {isMember && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeMutation.mutate(it.id)}
                  disabled={removeMutation.isPending}
                  aria-label={t('groups.collections.remove', 'Remove')}
                  className="rounded-element"
                >
                  <Plus className="h-4 w-4 rotate-45" aria-hidden />
                  <Trash2 className="sr-only" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
