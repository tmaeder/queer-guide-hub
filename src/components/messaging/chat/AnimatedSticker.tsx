import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { useMotionTokens } from '@/lib/motion';
import { isLowEndDevice } from '@/lib/animation';
import { stickerMotion } from '@/lib/stickerMotion';

interface AnimatedStickerProps {
  src: string;
  label: string;
  /** Play the "stick on" entrance: only for messages that just arrived, never for history. */
  fresh: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * A chat sticker with queer-joy motion: it arrives and then moves the way its
 * motif does (see stickerMotion), again on tap or hover. Documented motion exception for /messages only; reduced motion
 * and low-end devices get the still image.
 */
export function AnimatedSticker({ src, label, fresh, className, style }: AnimatedStickerProps) {
  const { reduced } = useMotionTokens();
  const [still] = useState(() => reduced || isLowEndDevice());
  const controls = useAnimationControls();
  const m = useMemo(() => stickerMotion(src), [src]);

  useEffect(() => {
    if (still || !fresh) return;
    void controls.start(m.enter).then(() => controls.start(m.play));
  }, [still, fresh, controls, m]);

  if (still) return <img src={src} alt={label} title={label} className={className} style={style} />;

  const play = () => void controls.start(m.play);
  return (
    <motion.img
      src={src}
      alt={label}
      title={label}
      className={className}
      style={{ ...style, cursor: 'pointer', transformOrigin: m.origin }}
      initial={fresh ? { opacity: 0 } : false}
      animate={controls}
      onHoverStart={play}
      onTap={play}
    />
  );
}
