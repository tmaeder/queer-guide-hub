import { useEffect, useState } from 'react';
import { motion, useMotionValue, useTransform, useReducedMotion, type PanInfo } from 'motion/react';
import { Heart, UserRound, X } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { deckBodyLine, tileMeta } from '@/lib/intimate/tileMeta';
import { cn } from '@/lib/utils';
import { MemberPhotoImg } from '@/components/people/MemberPhotoImg';

export interface SwipeableCard {
  id: string;
  avatar_url?: string | null;
  display_name?: string | null;
  age_band?: string | null;
  body_type?: string | null;
  height_cm?: number | null;
  role?: string[] | null;
}

interface SwipeDeckProps {
  cards: SwipeableCard[];
  onLike: (id: string) => void;
  onPass: (id: string) => void;
  className?: string;
}

const SWIPE_THRESHOLD_PX = 90;

/**
 * Arrow keys only drive the deck when focus is not in something that uses
 * them itself: the filter search box, a slider, an open menu.
 */
function keyBelongsToControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.closest('input, textarea, select, [role="slider"], [role="dialog"], [role="menu"]'))
    return true;
  return false;
}

/**
 * Card-stack discovery UI. Top card is interactive: drag horizontally to
 * pass (left) or like (right); release past the threshold to commit.
 * Keyboard: ArrowLeft = pass, ArrowRight = like.
 *
 * prefers-reduced-motion: drag is still allowed (functional) but the
 * spring physics and rotation are flattened. Background cards do not
 * animate scale.
 */
export function SwipeDeck({ cards, onLike, onPass, className }: SwipeDeckProps) {
  const [topId, setTopId] = useState<string | null>(cards[0]?.id ?? null);
  const reduced = useReducedMotion();
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 0, 200], reduced ? [0, 0, 0] : [-12, 0, 12]);
  const likeOpacity = useTransform(x, [0, SWIPE_THRESHOLD_PX], [0, 1]);
  const passOpacity = useTransform(x, [-SWIPE_THRESHOLD_PX, 0], [1, 0]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setTopId(cards[0]?.id ?? null);
    x.set(0);
  }, [cards, x]);

  useEffect(() => {
    if (!topId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || keyBelongsToControl(e.target)) return;
      if (e.key === 'ArrowLeft') {
        onPass(topId);
      } else if (e.key === 'ArrowRight') {
        onLike(topId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [topId, onLike, onPass]);

  const onDragEnd = (_e: unknown, info: PanInfo) => {
    if (!topId) return;
    if (info.offset.x > SWIPE_THRESHOLD_PX) {
      onLike(topId);
    } else if (info.offset.x < -SWIPE_THRESHOLD_PX) {
      onPass(topId);
    }
    x.set(0);
  };

  if (cards.length === 0) {
    return (
      <div
        className={cn(
          'mx-auto flex aspect-[4/5] w-full max-w-sm flex-col items-center justify-center gap-4 rounded-container bg-surface-container p-6 text-center',
          className,
        )}
      >
        <p className="text-title font-bold">No one left in your deck.</p>
        <p className="text-13 text-muted-foreground">
          New people appear as they join. Widening a filter shows more now.
        </p>
      </div>
    );
  }

  const visible = cards.slice(0, 3);
  const top = cards[0];
  const topName = top.display_name ?? 'Member';

  return (
    <div className={cn('flex flex-col items-center gap-4', className)}>
      <p className="text-13 text-muted-foreground tabular-nums" aria-live="polite">
        {cards.length} {cards.length === 1 ? 'person' : 'people'} left
      </p>

      {/* The stack is a fixed 4:5 box so the cards can be absolutely stacked
          without a magic pixel height; the photo takes what the text leaves. */}
      <div className="relative aspect-[4/5] w-full max-w-sm">
        {visible.map((card, i) => {
          const isTop = i === 0;
          const name = card.display_name ?? 'Member';
          const meta = tileMeta(card);
          const body = deckBodyLine(card);
          return (
            <motion.div
              key={card.id}
              className={cn(
                'absolute inset-0 flex flex-col overflow-hidden rounded-container bg-card select-none',
                isTop ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none',
              )}
              style={isTop ? { x, rotate, zIndex: 10 } : { zIndex: 10 - i }}
              // A card that moves up to the top must settle back to full size;
              // leaving `animate` undefined kept it at its background scale.
              animate={reduced ? undefined : { scale: 1 - i * 0.04, y: i * 12 }}
              drag={isTop ? 'x' : false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.8}
              onDragEnd={isTop ? onDragEnd : undefined}
              aria-hidden={!isTop}
            >
              <div className="relative min-h-0 flex-1 bg-surface-container">
                {card.avatar_url ? (
                  <MemberPhotoImg
                    src={card.avatar_url}
                    className="h-full w-full object-contain"
                    draggable={false}
                    fallback={null}
                  />
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center text-display font-bold text-muted-foreground"
                    aria-hidden
                  >
                    {name.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 px-4 pb-4 pt-2">
                <p className="truncate text-title font-bold">{name}</p>
                <p className="min-h-5 truncate text-13 text-muted-foreground">{meta}</p>
                <p className="min-h-5 truncate text-13 text-muted-foreground">{body}</p>
              </div>
              {isTop && (
                <>
                  <motion.div
                    style={{ opacity: likeOpacity }}
                    className="pointer-events-none absolute left-4 top-4 rounded-badge bg-foreground px-2.5 py-1 text-sm font-bold uppercase tracking-wider text-background"
                  >
                    Like
                  </motion.div>
                  <motion.div
                    style={{ opacity: passOpacity }}
                    className="pointer-events-none absolute right-4 top-4 rounded-badge bg-card px-2.5 py-1 text-sm font-bold uppercase tracking-wider shadow-soft"
                  >
                    Pass
                  </motion.div>
                </>
              )}
            </motion.div>
          );
        })}
      </div>

      <div className="flex items-center gap-4">
        <Button
          type="button"
          variant="soft"
          onClick={() => topId && onPass(topId)}
          aria-label={`Pass on ${topName}`}
          className="h-14 w-14 rounded-full p-0 shadow-soft [&_svg]:size-6"
        >
          <X aria-hidden />
        </Button>
        <Button
          variant="soft"
          asChild
          className="h-11 w-11 rounded-full p-0"
          aria-label={`Open ${topName}'s profile`}
        >
          <LocalizedLink to={`/user/${top.id}/dating`}>
            <UserRound aria-hidden />
          </LocalizedLink>
        </Button>
        <Button
          type="button"
          onClick={() => topId && onLike(topId)}
          aria-label={`Like ${topName}`}
          className="h-14 w-14 rounded-full p-0 shadow-soft [&_svg]:size-6"
        >
          <Heart className="fill-track-pink" aria-hidden />
        </Button>
      </div>

      <p className="hidden text-13 text-muted-foreground sm:block">
        Drag the card, or press ← to pass and → to like.
      </p>
    </div>
  );
}
