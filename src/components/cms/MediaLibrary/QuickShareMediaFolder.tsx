import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { untypedRpc } from '@/integrations/supabase/untyped';

export function QuickShareMediaFolder({ tag }: { tag: string }) {
  const [copied, setCopied] = useState(false);
  const share = useMutation({
    mutationFn: async (hours: 3 | 24) => {
      const { data, error } = await untypedRpc<{ token: string; expires_at: string }>(
        'create_media_folder_quick_share',
        { p_tag_slug: tag, p_hours: hours },
      );
      if (error || !data) throw new Error(error?.message ?? 'Could not create a share link');
      return data;
    },
  });
  const url = share.data && new URL(`/share/media-folder#${share.data.token}`, location.origin).href;

  return (
    <Dialog onOpenChange={(open) => { if (!open) { share.reset(); setCopied(false); } }}>
      <DialogTrigger asChild><Button variant="outline" size="sm">Quick share</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share {tag}</DialogTitle>
          <DialogDescription>
            Anyone with the link can view the public pictures in this tag group until it expires.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Button disabled={share.isPending} onClick={() => { setCopied(false); share.mutate(3); }}>3 hours</Button>
          <Button disabled={share.isPending} onClick={() => { setCopied(false); share.mutate(24); }}>24 hours</Button>
        </div>
        {share.isPending && <p role="status">Creating link…</p>}
        {share.isError && <p role="alert">{share.error.message}</p>}
        {url && (
          <div className="space-y-2">
            <Input aria-label="Share link" value={url} readOnly onFocus={(event) => event.target.select()} />
            <Button variant="outline" onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}>{copied ? 'Link copied' : 'Copy link'}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
