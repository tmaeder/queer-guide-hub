import { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/layout/PageContainer';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';

interface SharedPicture {
  id: string;
  url: string | null;
  storage_path: string | null;
  alt: string | null;
  attribution: string | null;
  license: string | null;
}

interface SharedFolderPage {
  name: string;
  expires_at: string;
  pictures: SharedPicture[];
  has_more: boolean;
}

function SharedFolder({ token }: { token: string }) {
  const [expired, setExpired] = useState(false);
  const folder = useInfiniteQuery({
    queryKey: ['shared-media-folder', token],
    initialPageParam: null as string | null,
    enabled: /^[0-9a-f]{64}$/.test(token) && !expired,
    retry: false,
    gcTime: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await untypedRpc<SharedFolderPage>('read_media_folder_quick_share', {
        p_token: token,
        p_after: pageParam,
      });
      if (error) throw new Error('Could not load shared media');
      return data;
    },
    getNextPageParam: (last) => (last?.has_more ? last.pictures.at(-1)?.id : undefined),
  });
  const pages = folder.data?.pages;
  const first = pages?.[0];
  const deadline = first?.expires_at;
  useEffect(() => {
    if (!deadline) return;
    const timeout = window.setTimeout(
      () => setExpired(true),
      Math.max(0, Date.parse(deadline) - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [deadline]);

  if (folder.isLoading) return <p role="status">Loading pictures…</p>;
  if (expired || !first || pages?.at(-1) === null) {
    return (
      <p>
        {folder.isError
          ? 'Could not load this folder.'
          : 'This share link is invalid or has expired.'}
      </p>
    );
  }

  const pictures = pages?.flatMap((page) => page?.pictures ?? []) ?? [];
  return (
    <>
      <h1 className="text-2xl font-semibold">{first.name}</h1>
      {pictures.length === 0 && <p className="mt-4">No pictures are available.</p>}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {pictures.map((picture) => {
          const src =
            picture.url ??
            (picture.storage_path
              ? supabase.storage.from('cms-media').getPublicUrl(picture.storage_path).data.publicUrl
              : null);
          if (!src) return null;
          return (
            <figure key={picture.id}>
              <img
                src={src}
                alt={picture.alt ?? ''}
                className="h-auto max-h-96 w-full select-none rounded-element object-contain"
                draggable={false}
                loading="lazy"
                referrerPolicy="no-referrer"
                onContextMenu={(event) => event.preventDefault()}
              />
              <ImageCredit attribution={picture.attribution} license={picture.license} />
            </figure>
          );
        })}
      </div>
      {folder.hasNextPage && (
        <Button
          className="mt-4"
          variant="outline"
          disabled={folder.isFetchingNextPage}
          onClick={() => void folder.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </>
  );
}

export default function SharedMediaFolder() {
  const token = useLocation().hash.slice(1);
  return (
    <PageContainer>
      <title>Shared pictures | queer.guide</title>
      <meta name="robots" content="noindex,nofollow" />
      <meta name="referrer" content="no-referrer" />
      <SharedFolder key={token} token={token} />
    </PageContainer>
  );
}
