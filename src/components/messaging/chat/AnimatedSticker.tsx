import { useEffect, useState, type CSSProperties } from 'react';
import { motion, useAnimate } from 'motion/react';
import { useMotionTokens } from '@/lib/motion';
import { isLowEndDevice } from '@/lib/animation';
import { PART_MOVES, stickerEntrance } from '@/lib/stickerMotion';
import STICKER_PARTS from '@/lib/stickerParts.json';

interface Part {
  move: string;
  ox: number;
  oy: number;
  delay: number;
}

/** Layers bottom to top: "b<n>" still art, "p<n>" moving part, in the sticker's drawing order. */
interface StickerLayers {
  order: string[];
  parts: Part[];
}

interface AnimatedStickerProps {
  src: string;
  label: string;
  /** Play the "stick on" entrance: only for messages that just arrived, never for history. */
  fresh: boolean;
  className?: string;
  style?: CSSProperties;
}

const LAYERS = STICKER_PARTS as Record<string, StickerLayers>;
const LAYER = 'absolute inset-0 h-full w-full';

function playParts(root: HTMLElement | null, animate: ReturnType<typeof useAnimate>[1]) {
  root?.querySelectorAll<HTMLImageElement>('[data-move]').forEach((el) => {
    const m = PART_MOVES[el.dataset.move ?? ''];
    if (m) void animate(el, m.k, { ...m.t, delay: Number(el.dataset.delay) || 0 });
  });
}

/**
 * A chat sticker whose motif moves part by part (a flogger's falls swing, a
 * candle flickers), once when it arrives and again on tap or hover. Documented
 * motion exception for /messages only; reduced motion and low-end devices get
 * the still image.
 */
export function AnimatedSticker({ src, label, fresh, className, style }: AnimatedStickerProps) {
  const { reduced } = useMotionTokens();
  const [still] = useState(() => reduced || isLowEndDevice());
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const key = src.match(/\/stickers\/(.+)\.webp$/)?.[1] ?? '';
  const layers = LAYERS[key];
  const dir = `/stickers/${key}`;

  const play = () => playParts(scope.current, animate);

  useEffect(() => {
    const root = scope.current;
    if (still || !layers || !fresh || !root) return;
    const e = stickerEntrance(key.split('/')[0]);
    void animate(root, e.k, e.t).then(() => playParts(root, animate));
  }, [still, layers, fresh, key, scope, animate]);

  if (still || !layers)
    return <img src={src} alt={label} title={label} className={className} style={style} />;

  const layer = (name: string) => {
    if (name[0] === 'b')
      return <img key={name} src={`${dir}/${name}.webp`} alt="" className={LAYER} />;
    const p = layers.parts[Number(name.slice(1))];
    return (
      <img
        key={name}
        src={`${dir}/${name}.webp`}
        alt=""
        className={LAYER}
        data-move={p.move}
        data-delay={p.delay}
        style={{ transformOrigin: `${p.ox}% ${p.oy}%`, ...PART_MOVES[p.move]?.rest }}
      />
    );
  };
  return (
    <motion.div
      ref={scope}
      role="img"
      aria-label={label}
      title={label}
      className={`relative cursor-pointer ${className ?? ''}`}
      style={{ ...style, opacity: fresh ? 0 : undefined }}
      onHoverStart={play}
      onTap={play}
    >
      <img src={`${dir}/paper.webp`} alt="" className={LAYER} />
      {layers.order.map(layer)}
    </motion.div>
  );
}
