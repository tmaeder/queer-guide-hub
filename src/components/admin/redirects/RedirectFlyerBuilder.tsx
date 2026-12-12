import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import { useRedirectDomainChoices } from '@/hooks/useRedirectDomainChoices';
import { memberRedirectApi, type MemberLink } from '@/lib/redirects/memberApi';
import { buildCampaignDestination } from '@/lib/redirects/linkTools';
import { validateSlug } from '@/lib/redirects/validation';
import { DEFAULT_QR_STYLE, generateQr, qrTrackingUrl } from '@/lib/redirects/qr';
import {
  buildFlyerDocument,
  FLYER_COPY,
  FLYER_DESIGNS,
  FLYER_TARGETS,
  flyerCampaign,
  flyerSlug,
  printFlyerDocument,
  slugPart,
  type FlyerDesign,
  type FlyerFormat,
  type FlyerLang,
} from '@/lib/redirects/flyer';
import { getCspNonce } from '@/lib/cspNonce';
import { RedirectDomainSelect } from './RedirectDomainSelect';

const selectClass = 'w-full rounded-element border bg-background p-2 text-sm';

/** An existing flyer link: the builder opens on the print step and creates nothing. */
export interface FlyerReprint {
  shortUrl: string;
  design: FlyerDesign;
  lang: FlyerLang;
}

export function RedirectFlyerBuilder({
  onClose,
  reprint,
}: {
  onClose: () => void;
  reprint?: FlyerReprint;
}) {
  const [design, setDesign] = useState<FlyerDesign>(reprint?.design ?? 'main');
  const [lang, setLang] = useState<FlyerLang>(reprint?.lang ?? 'de');
  const [city, setCity] = useState('');
  const [spot, setSpot] = useState('');
  const [slugOverride, setSlugOverride] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState<{ shortUrl: string; qrSvg?: string } | null>(
    reprint ? { shortUrl: reprint.shortUrl } : null,
  );
  const { user } = useAuth();
  const domain = useRedirectDomainChoices(user?.id);
  const client = useQueryClient();
  const slug = (slugOverride ?? (slugPart(city) ? flyerSlug(design, lang, city, spot) : '')).trim();
  // A hand-edited slug stops matching once the flyer it names changes.
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setSlugOverride(null);
    };

  const create = async () => {
    setError('');
    const valid = validateSlug(slug);
    if (!slugPart(city))
      return setError('Enter the city where the flyers will be distributed, in Latin letters.');
    if (!valid.valid) return setError(valid.error ?? 'Invalid slug');
    if (!domain.valid) return setError('Choose an available domain before creating a link.');
    setBusy(true);
    try {
      const target = buildCampaignDestination(
        FLYER_TARGETS[design],
        flyerCampaign(design, lang, city, spot),
        [],
      );
      const result = await memberRedirectApi<{ link: MemberLink }>('/links', 'POST', {
        slug,
        isDomainRoot: false,
        target,
        domainId: domain.domainId,
        folderId: null,
        tagIds: [],
      });
      const shortUrl = result?.link?.shortUrl;
      if (!shortUrl)
        throw new Error('Could not create the link. Check that the slug is available.');
      // The link exists from here on; the QR is made at print time, so a QR failure can be retried.
      setLink({ shortUrl });
      await client.invalidateQueries({ queryKey: ['redirect-link-workspace'] });
      await client.invalidateQueries({ queryKey: ['cms-content-list'] });
      await client.invalidateQueries({ queryKey: ['flyer-campaigns'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the flyer link');
    } finally {
      setBusy(false);
    }
  };

  const print = async (format: FlyerFormat) => {
    if (!link) return;
    setError('');
    try {
      const qrSvg =
        link.qrSvg ??
        (await generateQr(qrTrackingUrl(link.shortUrl, true), { ...DEFAULT_QR_STYLE, level: 'Q' }))
          .svg;
      if (!link.qrSvg) setLink({ ...link, qrSvg });
      await printFlyerDocument(
        buildFlyerDocument({
          design,
          lang,
          format,
          qrSvg,
          shortUrl: link.shortUrl,
          origin: window.location.origin,
          nonce: getCspNonce(),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not print the flyer');
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{link ? 'Flyer ready to print' : 'Print flyers'}</DialogTitle>
          <DialogDescription>
            {link
              ? 'Scans of this flyer appear in the short link’s tracking report.'
              : 'Each city gets its own tracked short link, so scans show where the flyers were handed out.'}
          </DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="space-y-4">
            <div className="rounded-element bg-muted p-4">
              <p className="mb-2 text-xs font-medium">Tracked link</p>
              <p className="break-all font-mono text-xs">{link.shortUrl}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void print('a4')}>Print A4 (4 per page)</Button>
              <Button variant="outline" onClick={() => void print('a6')}>
                Print A6 with bleed
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Choose “Save as PDF” in the print dialog for a print shop file. Turn on background
              graphics if the colours are missing.
            </p>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="flyer-design">Design</Label>
                <select
                  id="flyer-design"
                  className={selectClass}
                  value={design}
                  onChange={(e) => change(setDesign)(e.target.value as FlyerDesign)}
                >
                  {FLYER_DESIGNS.map((key) => (
                    <option key={key} value={key}>
                      {FLYER_COPY[lang][key].head} ({FLYER_TARGETS[key]})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="flyer-lang">Language</Label>
                <select
                  id="flyer-lang"
                  className={selectClass}
                  value={lang}
                  onChange={(e) => change(setLang)(e.target.value as FlyerLang)}
                >
                  <option value="de">Deutsch</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="flyer-city">City</Label>
                <Input
                  id="flyer-city"
                  value={city}
                  onChange={(e) => change(setCity)(e.target.value)}
                  placeholder="Zürich"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="flyer-spot">Spot (optional)</Label>
                <Input
                  id="flyer-spot"
                  value={spot}
                  onChange={(e) => change(setSpot)(e.target.value)}
                  placeholder="Pride, a bar, a festival"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="flyer-slug">Short-link slug</Label>
              <Input
                id="flyer-slug"
                value={slug}
                onChange={(e) => {
                  const value = e.target.value.toLowerCase();
                  setSlugOverride(value.trim() ? value : null);
                }}
                required
              />
            </div>
            <RedirectDomainSelect selection={domain} slug={slug} disabled={busy} />
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy || !domain.valid}>
              {busy ? 'Creating…' : 'Create tracked link'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
