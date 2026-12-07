import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Link2, XCircle } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  useCreateKinkShareLink,
  useMyKinkShareLinks,
  useRevokeKinkShareLink,
} from '@/hooks/useKinkShare';
import { useKinkTaxonomy } from '@/hooks/useKinkTaxonomy';
import { useKinkVisibilityDraft } from '@/hooks/useKinkVisibilityDraft';
import { kinkLabel } from '@/lib/kinks/types';

const TTL_OPTIONS = [
  { value: 'none', label: 'Never expires', ttl: null },
  { value: '7d', label: '7 days', ttl: '7 days' },
  { value: '30d', label: '30 days', ttl: '30 days' },
] as const;

function shareUrl(code: string) {
  return `${window.location.origin}/tools/checklist/s/${code}`;
}

/**
 * Create / copy / revoke share links, and pick which categories they show
 * (`include_in_share`, saved on change). Every link is revocable, optionally
 * expiring, and only shown to signed-in 18+ members, never anonymously.
 */
export function KinkShareManager() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.split('-')[0] ?? 'en';
  const { toast } = useToast();
  const { data: taxonomy } = useKinkTaxonomy();
  const draft = useKinkVisibilityDraft();
  const { data: links } = useMyKinkShareLinks();
  const create = useCreateKinkShareLink();
  const revoke = useRevokeKinkShareLink();
  const [ttl, setTtl] = useState<(typeof TTL_OPTIONS)[number]['value']>('none');

  const active = (links ?? []).filter(
    (l) => !l.revoked_at && (!l.expires_at || new Date(l.expires_at) > new Date()),
  );

  const handleCreate = async () => {
    const opt = TTL_OPTIONS.find((o) => o.value === ttl);
    const code = await create.mutateAsync({ ttl: opt?.ttl ?? null });
    await navigator.clipboard.writeText(shareUrl(code)).catch(() => undefined);
    toast({ title: 'Share link created and copied.' });
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <Link2 className="h-4 w-4" />
          Share links
        </h2>
        <p className="mt-1 text-13 text-muted-foreground">
          A link shows only the categories ticked below, only to signed-in 18+ members. You can
          revoke any link at any time.
        </p>
      </div>

      {taxonomy && draft.loaded && (
        <fieldset>
          <legend className="text-13 font-medium">Show on share links</legend>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {taxonomy.categories.map((cat) => (
              <li key={cat.id} className="flex items-center gap-2">
                <Checkbox
                  id={`kink-share-${cat.id}`}
                  checked={draft.get(cat.id).include_in_share}
                  onCheckedChange={(checked) =>
                    draft.save([{ category_id: cat.id, include_in_share: checked === true }])
                  }
                />
                <Label htmlFor={`kink-share-${cat.id}`} className="text-sm font-normal">
                  {kinkLabel(cat, lang)}
                </Label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select value={ttl} onValueChange={(v) => setTtl(v as typeof ttl)}>
          <SelectTrigger className="w-40 rounded-element">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TTL_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button onClick={handleCreate} disabled={create.isPending} className="rounded-element">
          Create link
        </Button>
      </div>

      {active.length > 0 && (
        <ul className="">
          {active.map((link) => (
            <li key={link.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <code className="text-13">{shareUrl(link.code)}</code>
                <p className="text-xs2 text-muted-foreground">
                  {link.view_count} views
                  {link.expires_at
                    ? ` · expires ${new Date(link.expires_at).toLocaleDateString()}`
                    : ''}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-element"
                  aria-label="Copy link"
                  onClick={async () => {
                    await navigator.clipboard.writeText(shareUrl(link.code)).catch(() => undefined);
                    toast({ title: 'Copied.' });
                  }}
                >
                  <Copy className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-element"
                  aria-label="Revoke link"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(link.id)}
                >
                  <XCircle className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
