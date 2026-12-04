import { useQuery } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { ImageCredit } from '@/components/ui/ImageCredit';

interface PortraitCredit {
  attribution: string | null;
  license: string | null;
  source_ref: string | null;
}

export function PersonalityPortraitCredit({ imageUrl }: { imageUrl: string }) {
  const { data: credit } = useQuery({
    queryKey: ['personality-portrait-credit', imageUrl],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<PortraitCredit | null> => {
      const { data, error } = await untypedFrom('image_assets')
        .select('attribution, license, source_ref')
        .eq('url', imageUrl)
        .eq('status', 'active')
        .eq('access_level', 'public')
        .eq('is_flagged', false)
        .maybeSingle();
      if (error) throw error;
      return data as PortraitCredit | null;
    },
  });

  if (!credit || (!credit.attribution && !credit.license)) return null;
  const licenseInAttribution =
    credit.license && credit.attribution?.toLowerCase().includes(credit.license.toLowerCase());
  const caption = (
    <ImageCredit
      attribution={credit.attribution}
      license={licenseInAttribution ? null : credit.license}
    />
  );
  return (
    <figcaption className="mt-2 break-words text-2xs text-muted-foreground">
      {credit.source_ref && /^https:\/\//i.test(credit.source_ref) ? (
        <a href={credit.source_ref} className="underline underline-offset-2">
          {caption}
        </a>
      ) : (
        caption
      )}
    </figcaption>
  );
}
