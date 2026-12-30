import React, { useRef, useEffect } from 'react';
import { Heart } from '@/components/icons';
import { Button } from './button';
import { useFavorites, FavoriteType } from '@/hooks/useFavorites';
import { useHaptics } from '@/hooks/useHaptics';
import { useSaveAction } from '@/hooks/useSearchActions';

interface FavoriteButtonProps {
  itemId: string;
  type: FavoriteType;
  variant?: 'default' | 'ghost';
  // `tap` is a 44×44 hit-target variant for overlay buttons on cards.
  // Use it where touch-target is the constraint; keep `sm` for list rows
  // and compact controls where 32px is intentional.
  size?: 'sm' | 'md' | 'lg' | 'tap';
}

const sizeStyles: Record<string, React.CSSProperties> = {
  sm: { height: 32, width: 32 },
  md: { height: 40, width: 40 },
  lg: { height: 48, width: 48 },
  tap: { height: 44, width: 44 },
};

const iconPixels: Record<string, number> = {
  sm: 16,
  md: 20,
  lg: 24,
  tap: 18,
};

export const FavoriteButton = ({
  itemId,
  type,
  variant = 'ghost',
  size = 'sm',
}: FavoriteButtonProps) => {
  const { isFavorited, toggleFavorite } = useFavorites(type);
  const favorited = isFavorited(itemId);
  const { trigger } = useHaptics();
  const trackSave = useSaveAction();

  const [animating, setAnimating] = React.useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    trigger(favorited ? 'nudge' : 'success');
    if (!favorited) {
      setAnimating(true);
      clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setAnimating(false), 400);
    }
    toggleFavorite(itemId);
    // Feed search-proxy bias vector. `favorited` is the previous state — invert.
    trackSave({ type, id: itemId }, !favorited);
  };

  const iconSize = iconPixels[size];

  return (
    <Button
      variant={variant}
      size="icon"
      onClick={handleClick}
      className="transition-colors duration-fast"
      style={{
        ...sizeStyles[size],
        color: favorited ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))',
      }}
      aria-label={favorited ? 'Remove from favorites' : 'Add to favorites'}
    >
      <Heart
        className={`${animating ? 'heart-pop ' : ''}transition-[fill] duration-fast`}
        style={{
          height: iconSize,
          width: iconSize,
          fill: favorited ? 'currentColor' : 'none',
        }}
      />
    </Button>
  );
};
