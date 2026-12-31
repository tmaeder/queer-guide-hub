import { useEffect, useState, type CSSProperties } from 'react';
import { motion, useAnimationControls, type TargetAndTransition } from 'motion/react';
import { useMotionTokens } from '@/lib/motion';
import { isLowEndDevice } from '@/lib/animation';

interface AnimatedStickerProps {
  src: string;
  label: string;
  /** Play the "stick on" entrance: only for messages that just arrived, never for history. */
  fresh: boolean;
  className?: string;
  style?: CSSProperties;
}

/** What a sticker does when tapped or hovered, by pack. */
function playFor(src: string): TargetAndTransition {
  const pack = src.split('/')[2] ?? '';
  if (pack === 'flags')
    return {
      skewY: [0, 4, -4, 3, -2, 0],
      rotate: [0, -2, 2, -1, 0],
      transition: { duration: 1.1, ease: 'easeInOut' },
    };
  if (pack.startsWith('slogans'))
    return {
      y: [0, -14, 0, -6, 0],
      scale: [1, 1.06, 0.97, 1.02, 1],
      transition: { duration: 0.8, ease: 'easeOut' },
    };
  return { rotate: [0, -9, 8, -5, 3, 0], transition: { duration: 0.7, ease: 'easeInOut' } };
}

/**
 * A chat sticker with queer-joy motion: it sticks on when it arrives and moves
 * when tapped. Documented motion exception for /messages only; reduced motion
 * and low-end devices get the still image.
 */
export function AnimatedSticker({ src, label, fresh, className, style }: AnimatedStickerProps) {
  const { reduced } = useMotionTokens();
  const [still] = useState(() => reduced || isLowEndDevice());
  const controls = useAnimationControls();

  useEffect(() => {
    if (still || !fresh) return;
    void controls
      .start({
        opacity: [0, 1, 1],
        scale: [1.35, 0.92, 1],
        rotate: [-14, 4, 0],
        transition: { duration: 0.55, ease: [0.34, 1.56, 0.64, 1] },
      })
      .then(() => controls.start(playFor(src)));
  }, [still, fresh, controls, src]);

  if (still) return <img src={src} alt={label} title={label} className={className} style={style} />;

  const play = () => void controls.start(playFor(src));
  return (
    <motion.img
      src={src}
      alt={label}
      title={label}
      className={className}
      style={{ ...style, cursor: 'pointer', originY: 1 }}
      initial={fresh ? { opacity: 0 } : false}
      animate={controls}
      onHoverStart={play}
      onTap={play}
    />
  );
}
