import type { ImgHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { avatarLabels } from '@/lib/avatarLabels';
import { useAvatarVisibility } from '@/hooks/useAvatarVisibility';

type Props = ImgHTMLAttributes<HTMLImageElement> & {
  src: string;
  /** Shown instead of the photo when the viewer hides its label. */
  fallback: ReactNode;
};

/**
 * A member's profile photo drawn as a plain <img>, honouring its content label
 * (src/lib/avatarLabels.ts) the same way AvatarImage does. Unlabelled photos
 * render directly and never load the viewer's moderation prefs.
 */
export function MemberPhotoImg(props: Props) {
  return avatarLabels(props.src).length > 0 ? <Labelled {...props} /> : <Plain {...props} />;
}

function Plain({ fallback: _fallback, ...img }: Props) {
  return <img alt="" {...img} />;
}

function Labelled({ fallback, className, ...img }: Props) {
  const visibility = useAvatarVisibility(img.src);
  if (visibility === 'hide') return <>{fallback}</>;
  if (visibility === 'show') return <img alt="" className={className} {...img} />;
  // Blurred: the wrapper clips the scaled-up blur to the photo's own box.
  return (
    <span className="block h-full w-full overflow-hidden">
      <img alt="" className={cn(className, 'scale-110 blur-xl')} {...img} />
    </span>
  );
}
