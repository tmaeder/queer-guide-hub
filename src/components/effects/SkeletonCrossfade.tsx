import { motion } from 'motion/react';
import { useMotionTokens } from '@/lib/motion';

interface SkeletonCrossfadeProps {
  loading: boolean;
  skeleton: React.ReactNode;
  children: React.ReactNode;
}

export function SkeletonCrossfade({ loading, skeleton, children }: SkeletonCrossfadeProps) {
  const { reduced, tweens } = useMotionTokens();
  if (loading) return <>{skeleton}</>;
  if (reduced) return <>{children}</>;

  return (
    <motion.div initial={{ opacity: 0.65 }} animate={{ opacity: 1 }} transition={tweens?.fast}>
      {children}
    </motion.div>
  );
}
