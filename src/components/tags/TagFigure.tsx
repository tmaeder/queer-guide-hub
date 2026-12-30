import type { ReactNode } from 'react';
import { KnowledgeCover } from '@/components/knowledge/KnowledgeSectionIntro';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { shouldShowTagFigure } from '@/lib/tags/tagFigureVisibility';
import { figuresForSlug } from './infographics/registry';

export interface TagFigureProps {
  children?: ReactNode;
  slug: string;
  name: string;
  imageUrl: string | null | undefined;
  imageAlt: string | null | undefined;
  imageSource: string | null | undefined;
  imageLicense: string | null | undefined;
  imageAttribution: string | null | undefined;
  imageExplicit: boolean | null | undefined;
  /** True when the whole page already sits behind the age gate, so the band
   *  does not ask a second time for the same thing. */
  pageAlreadyGated: boolean;
  /** Safe mode. Passed in rather than read from the provider so the predicate
   *  below and this component cannot disagree about it. */
  safeMode: boolean;
}

export function TagFigure({
  children,
  slug,
  name,
  imageUrl,
  imageAlt,
  imageSource,
  imageLicense,
  imageAttribution,
  imageExplicit,
  pageAlreadyGated,
  safeMode,
}: TagFigureProps) {
  const visible = shouldShowTagFigure({
    imageUrl,
    imageExplicit,
    pageAlreadyGated,
    safeMode,
    hasFigure: figuresForSlug(slug).length > 0,
  });
  if (!visible) return null;

  const alt = imageAlt?.trim() || name;

  return (
    <div id="photo">
      <KnowledgeCover
        media={
          <Image
            imageUrl={imageUrl}
            alt={alt}
            aspect="auto"
            frameClassName="bg-transparent"
            className="h-auto max-h-[28rem]"
            sizes="100vw"
            priority
            rounded="container"
            imageRole="hero"
            fallbackEntityType="default"
            fallbackKey={slug}
          />
        }
        credit={
          <ImageCredit
            className="rounded-element bg-track-ring/75 px-2 py-1 text-white"
            attribution={imageAttribution}
            license={imageLicense}
            source={imageSource}
          />
        }
      >
        {children}
      </KnowledgeCover>
    </div>
  );
}
