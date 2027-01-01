import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Heart, Plus, Check } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useWishlists } from '@/hooks/useWishlists';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

interface WishlistPickerProps {
  listingId: string;
  /** Optional: override the trigger button appearance for in-card overlays. */
  size?: 'sm' | 'tap';
}

/**
 * Heart-button + popover picker. Click the heart → opens a small list
 * of the user's wishlists with a checkmark next to ones containing the
 * listing. Tapping a row toggles membership in that list. A "+ New list"
 * input creates a list and adds the listing in one go.
 *
 * For unauthenticated users the heart still renders but redirects to
 * the auth flow via the parent toast.
 */
export function WishlistPicker({ listingId, size = 'tap' }: WishlistPickerProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { toast } = useToast();
  const {
    wishlists,
    isInAnyWishlist,
    isInWishlist,
    addToWishlist,
    removeFromWishlist,
    createWishlist,
    ensureDefaultWishlist,
  } = useWishlists();
  const [open, setOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);

  const filled = isInAnyWishlist(listingId);
  const px = size === 'tap' ? 44 : 32;
  const iconPx = size === 'tap' ? 18 : 16;

  const handleOpenChange = async (next: boolean) => {
    if (next && !user) {
      toast({
        title: t('marketplace.lists.signInToSave', 'Sign in to save listings'),
        description: t('marketplace.lists.signInHint', 'Create a free account to build wishlists.'),
        variant: 'default',
      });
      return;
    }
    if (next) {
      // Make sure the default list exists before showing the picker so
      // first-time users see at least one tappable option.
      await ensureDefaultWishlist();
    }
    setOpen(next);
  };

  const handleToggle = async (wishlistId: string) => {
    if (isInWishlist(listingId, wishlistId)) {
      await removeFromWishlist(wishlistId, listingId);
    } else {
      await addToWishlist(wishlistId, listingId);
    }
  };

  const handleCreate = async () => {
    const title = newTitle.trim();
    if (!title) return;
    setCreating(true);
    const list = await createWishlist(title);
    if (list) {
      await addToWishlist(list.id, listingId);
      setNewTitle('');
    }
    setCreating(false);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="transition-colors duration-fast"
          style={{
            height: px,
            width: px,
            color: filled ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))',
          }}
          aria-label={
            filled
              ? t('marketplace.lists.edit', 'Edit wishlists for this item')
              : t('marketplace.lists.add', 'Save to a wishlist')
          }
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <Heart
            className="transition-[fill] duration-fast"
            style={{
              height: iconPx,
              width: iconPx,
              fill: filled ? 'currentColor' : 'none',
            }}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-2">
          <p className="text-13 uppercase tracking-wide text-muted-foreground">
            {t('marketplace.lists.saveTo', 'Save to')}
          </p>
        </div>
        <div className="max-h-64 overflow-y-auto py-1">
          {wishlists.length === 0 && (
            <p className="px-4 py-2 text-sm text-muted-foreground">
              {t('marketplace.lists.none', 'No lists yet. Create one below.')}
            </p>
          )}
          {wishlists.map((w) => {
            const inList = isInWishlist(listingId, w.id);
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => handleToggle(w.id)}
                className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm hover:bg-muted"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="truncate">
                    {/* The default list is stored under its English name. */}
                    {w.is_default && w.title === 'Saved' ? t('common.saved', 'Saved') : w.title}
                  </span>
                  {w.is_default && (
                    <span className="shrink-0 text-2xs uppercase tracking-wide text-muted-foreground">
                      {t('marketplace.lists.default', 'default')}
                    </span>
                  )}
                </span>
                {inList && <Check size={16} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <div className="p-4">
          <div className="flex gap-2">
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t('marketplace.lists.newName', 'New list name')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreate();
                }
              }}
              aria-label={t('marketplace.lists.newName', 'New list name')}
            />
            <Button
              variant="default"
              size="icon"
              onClick={handleCreate}
              disabled={!newTitle.trim() || creating}
              aria-label={t('marketplace.lists.createAndSave', 'Create list and save')}
            >
              <Plus size={16} />
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
