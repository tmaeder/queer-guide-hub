import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  OUTREACH_PAGE_SIZE,
  useClaimOutreachBatches,
  useClaimOutreachCandidates,
  useClaimOutreachPreview,
  useClaimOutreachResume,
  useClaimOutreachSend,
  useClaimOutreachState,
  type OutreachCandidate,
  type OutreachItem,
  type OutreachListingType,
  type OutreachTier,
  type OutreachTrust,
} from '@/hooks/useClaimOutreach';
import { listingPublicPath } from '@/lib/listingOwnership';

const MAX_SELECTED = 50;
const key = (row: OutreachCandidate) => `${row.entity_type}:${row.entity_id}`;

/** "3 hours ago" in the page language; the cache is at most 6 hours old. */
function relativeTime(iso: string, locale: string | undefined): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return rtf.format(0, 'second');
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return rtf.format(-hours, 'hour');
  return rtf.format(-Math.floor(hours / 24), 'day');
}

function ErrorLine({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert" className="text-destructive">
      {error.message}
    </p>
  ) : null;
}

export function ClaimOutreachPanel() {
  const { t, i18n } = useTranslation();
  const [type, setType] = useState<OutreachListingType | null>(null);
  const [trust, setTrust] = useState<OutreachTrust | null>(null);
  const [country, setCountry] = useState('');
  // Each listing gets one email ever: start with the strongest listings.
  const [tier, setTier] = useState<OutreachTier | null>('high');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Map<string, OutreachItem>>(new Map());
  const stateQuery = useClaimOutreachState();
  const candidates = useClaimOutreachCandidates(
    { type, trust, tier, country: country.length === 2 ? country.toUpperCase() : null },
    page,
  );
  const batches = useClaimOutreachBatches();
  const send = useClaimOutreachSend();
  const resume = useClaimOutreachResume();
  const preview = useClaimOutreachPreview();
  const outreach = stateQuery.data;
  const rows = candidates.data ?? [];
  const items = [...selected.values()];
  // Never select more than today's cap still allows; the server would hold the rest back.
  const limit = Math.min(MAX_SELECTED, outreach?.remaining ?? 0);

  // Rows can drop out (sent, filtered, refetched): keep only selections still on screen.
  const [seenRows, setSeenRows] = useState(candidates.data);
  if (candidates.data !== seenRows) {
    setSeenRows(candidates.data);
    const present = new Set((candidates.data ?? []).map(key));
    if ([...selected.keys()].some((k) => !present.has(k)))
      setSelected(new Map([...selected].filter(([k]) => present.has(k))));
  }

  function resetSelection() {
    setSelected(new Map());
    preview.reset();
  }
  function toggle(row: OutreachCandidate, checked: boolean) {
    const next = new Map(selected);
    if (checked && next.size < limit)
      next.set(key(row), { type: row.entity_type, id: row.entity_id });
    else next.delete(key(row));
    setSelected(next);
  }
  function selectAll() {
    setSelected(
      new Map(
        rows.slice(0, limit).map((row) => [key(row), { type: row.entity_type, id: row.entity_id }]),
      ),
    );
  }

  const typeLabels: Record<OutreachListingType, string> = {
    venues: t('ownership.types.venues', 'Venue'),
    organizations: t('ownership.types.organizations', 'Organization'),
    hotels: t('ownership.types.hotels', 'Hotel'),
  };

  return (
    <section className="grid gap-4 rounded-container border p-6">
      <header className="grid gap-2">
        <h2 className="text-xl font-semibold">{t('ownership.outreach.title', 'Outreach')}</h2>
        <p className="text-sm text-muted-foreground">
          {t(
            'ownership.outreach.intro',
            'Email the address on a listing a one-time link to manage it. Each listing gets one email, ever.',
          )}
        </p>
        {outreach && (
          <p>
            {t('ownership.outreach.sentToday', 'Sent in the last 24 hours: {{sent}} of {{cap}}', {
              sent: outreach.sent_24h,
              cap: outreach.cap,
            })}
          </p>
        )}
        {outreach && (
          <p>
            {t('ownership.outreach.highLeft', 'High-quality listings left: {{count}}', {
              count: outreach.high_rows ?? 0,
            })}
          </p>
        )}
        {outreach?.pool_refreshed_at && (
          <p className="text-sm text-muted-foreground">
            {t('ownership.outreach.poolUpdated', 'Candidate list updated {{time}}.', {
              time: relativeTime(outreach.pool_refreshed_at, i18n?.language),
            })}{' '}
            {t(
              'ownership.outreach.poolHelp',
              'It updates every 6 hours; listings already emailed or claimed drop out at once.',
            )}
          </p>
        )}
        {outreach && !outreach.paused && outreach.remaining === 0 && (
          <p>
            {t(
              'ownership.outreach.capReached',
              'The daily limit is reached. Try again once earlier emails are more than 24 hours old.',
            )}
          </p>
        )}
        <ErrorLine error={stateQuery.error} />
      </header>

      {outreach?.paused && (
        <div role="alert" className="grid gap-2 rounded-element bg-muted p-4">
          <p className="font-semibold">{t('ownership.outreach.paused', 'Sending is paused.')}</p>
          {outreach.pause_reason && <p>{outreach.pause_reason}</p>}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="justify-self-start" disabled={resume.isPending}>
                {t('ownership.outreach.resume', 'Resume sending')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t('ownership.outreach.resumeTitle', 'Resume sending?')}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {t(
                    'ownership.outreach.resumeHelp',
                    'Only resume once you have checked why sending paused. Earlier complaints and bounces stop counting.',
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={() => resume.mutate()}>
                  {t('ownership.outreach.resumeConfirm', 'Resume')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      <ErrorLine error={resume.error} />

      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-2 text-sm">
          {t('ownership.outreach.quality', 'Quality')}
          <Select
            value={tier ?? 'all'}
            onValueChange={(value) => {
              setTier(value === 'all' ? null : (value as OutreachTier));
              setPage(0);
              resetSelection();
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="high">{t('ownership.outreach.high', 'High quality')}</SelectItem>
              <SelectItem value="normal">{t('ownership.outreach.normal', 'Other')}</SelectItem>
              <SelectItem value="all">{t('ownership.outreach.all', 'All')}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-2 text-sm">
          {t('ownership.outreach.type', 'Type')}
          <Select
            value={type ?? 'all'}
            onValueChange={(value) => {
              setType(value === 'all' ? null : (value as OutreachListingType));
              setPage(0);
              resetSelection();
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('ownership.outreach.all', 'All')}</SelectItem>
              {(Object.keys(typeLabels) as OutreachListingType[]).map((value) => (
                <SelectItem key={value} value={value}>
                  {typeLabels[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-2 text-sm">
          {t('ownership.outreach.trust', 'Verification')}
          <Select
            value={trust ?? 'all'}
            onValueChange={(value) => {
              setTrust(value === 'all' ? null : (value as OutreachTrust));
              setPage(0);
              resetSelection();
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('ownership.outreach.all', 'All')}</SelectItem>
              <SelectItem value="auto">{t('ownership.outreach.instant', 'Instant')}</SelectItem>
              <SelectItem value="review">{t('ownership.outreach.review', 'Review')}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-2 text-sm">
          {t('ownership.outreach.country', 'Country code')}
          <Input
            className="w-24"
            maxLength={2}
            placeholder="DE"
            value={country}
            onChange={(event) => {
              setCountry(event.target.value.replace(/[^a-z]/gi, ''));
              setPage(0);
              resetSelection();
            }}
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={rows.length === 0 || (selected.size === 0 && limit === 0)}
          onClick={() => (selected.size ? resetSelection() : selectAll())}
        >
          {selected.size
            ? t('ownership.outreach.clearSelection', 'Clear selection')
            : t('ownership.outreach.selectAll', 'Select all on page')}
        </Button>
        <Button
          variant="outline"
          disabled={items.length === 0 || preview.isPending}
          onClick={() => preview.mutate(items[0])}
        >
          {t('ownership.outreach.preview', 'Preview email')}
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              disabled={
                items.length === 0 ||
                send.isPending ||
                !outreach ||
                outreach.paused ||
                outreach.remaining === 0
              }
            >
              {t('ownership.outreach.send', 'Send to {{count}} listings', { count: items.length })}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t('ownership.outreach.sendTitle', 'Send {{count}} emails?', {
                  count: items.length,
                })}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t('ownership.outreach.sendHelp', 'Each listing gets one email, ever.')}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
              <AlertDialogAction onClick={() => send.mutate(items, { onSuccess: resetSelection })}>
                {t('ownership.outreach.sendConfirm', 'Send')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <p role="status">
        {send.data
          ? t(
              'ownership.outreach.result',
              'Sent {{sent}}. {{skipped}} not eligible. {{trimmed}} held back by the daily limit.',
              {
                sent: send.data.sent,
                skipped: send.data.skipped - (send.data.trimmed ?? 0),
                trimmed: send.data.trimmed ?? 0,
              },
            )
          : ''}
      </p>
      <ErrorLine error={send.error} />
      <ErrorLine error={preview.error} />
      {preview.data && (
        <div className="grid gap-2 rounded-element bg-muted p-4">
          <p className="font-semibold">{preview.data.subject}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{preview.data.text}</p>
        </div>
      )}

      <ErrorLine error={candidates.error} />
      {candidates.isPending ? (
        <p role="status">{t('ownership.loading', 'Loading listings…')}</p>
      ) : rows.length === 0 ? (
        <p>
          {outreach && !outreach.pool_refreshed_at
            ? t(
                'ownership.outreach.poolBuilding',
                'The candidate list is being built. It is ready within 6 hours.',
              )
            : t('ownership.outreach.empty', 'No listings to contact.')}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="sr-only">{t('ownership.outreach.select', 'Select')}</span>
              </TableHead>
              <TableHead>{t('ownership.outreach.listing', 'Listing')}</TableHead>
              <TableHead>{t('ownership.outreach.place', 'Place')}</TableHead>
              <TableHead>{t('ownership.outreach.email', 'Email')}</TableHead>
              <TableHead>{t('ownership.outreach.trust', 'Verification')}</TableHead>
              <TableHead>{t('ownership.outreach.quality', 'Quality')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={key(row)}>
                <TableCell>
                  <Checkbox
                    aria-label={t('ownership.outreach.selectRow', 'Select {{name}}', {
                      name: row.name,
                    })}
                    checked={selected.has(key(row))}
                    disabled={!selected.has(key(row)) && selected.size >= limit}
                    onCheckedChange={(checked) => toggle(row, checked === true)}
                  />
                </TableCell>
                <TableCell>
                  {row.slug ? (
                    <LocalizedLink
                      className="underline"
                      to={listingPublicPath(row.entity_type, row.slug)}
                    >
                      {row.name}
                    </LocalizedLink>
                  ) : (
                    row.name
                  )}
                  <span className="block text-sm text-muted-foreground">
                    {typeLabels[row.entity_type]}
                  </span>
                </TableCell>
                <TableCell>{[row.city, row.country_code].filter(Boolean).join(', ')}</TableCell>
                <TableCell className="break-all">{row.email_masked}</TableCell>
                <TableCell>
                  <Badge variant={row.trust === 'auto' ? 'mark-solid' : 'mark-dashed'}>
                    {row.trust === 'auto'
                      ? t('ownership.outreach.instant', 'Instant')
                      : t('ownership.outreach.review', 'Review')}
                  </Badge>
                </TableCell>
                <TableCell>
                  {row.tier === 'high' && (
                    <Badge variant="mark-solid">
                      {t('ownership.outreach.high', 'High quality')}
                    </Badge>
                  )}
                  {row.quality != null && (
                    <span className="block text-sm tabular-nums text-muted-foreground">
                      {row.quality}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(page > 0 || rows.length === OUTREACH_PAGE_SIZE) && (
        <nav aria-label={t('ownership.outreach.pages', 'Outreach pages')} className="flex gap-2">
          <Button
            variant="outline"
            disabled={page === 0}
            onClick={() => {
              setPage(page - 1);
              resetSelection();
            }}
          >
            {t('common.previous', 'Previous')}
          </Button>
          <Button
            variant="outline"
            disabled={rows.length < OUTREACH_PAGE_SIZE}
            onClick={() => {
              setPage(page + 1);
              resetSelection();
            }}
          >
            {t('common.next', 'Next')}
          </Button>
        </nav>
      )}

      <h3 className="text-lg font-semibold">{t('ownership.outreach.history', 'Sent batches')}</h3>
      <ErrorLine error={batches.error} />
      {batches.data?.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('ownership.outreach.date', 'Date')}</TableHead>
              <TableHead>{t('ownership.outreach.by', 'By')}</TableHead>
              <TableHead>{t('ownership.outreach.sent', 'Sent')}</TableHead>
              <TableHead>{t('ownership.outreach.claimed', 'Claimed')}</TableHead>
              <TableHead>{t('ownership.outreach.declined', 'Declined')}</TableHead>
              <TableHead>{t('ownership.outreach.bounced', 'Bounced')}</TableHead>
              <TableHead>{t('ownership.outreach.complained', 'Complaints')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batches.data.map((batch) => (
              <TableRow key={batch.id}>
                <TableCell>{new Date(batch.created_at).toLocaleString()}</TableCell>
                <TableCell>
                  {batch.origin === 'auto'
                    ? t('ownership.outreach.byAuto', 'Automatic')
                    : t('ownership.outreach.byAdmin', 'Admin')}
                </TableCell>
                <TableCell>{batch.sent_count}</TableCell>
                <TableCell>{batch.claimed}</TableCell>
                <TableCell>{batch.declined}</TableCell>
                <TableCell>{batch.bounced}</TableCell>
                <TableCell>{batch.complained}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p>{t('ownership.outreach.noBatches', 'No outreach sent yet.')}</p>
      )}
    </section>
  );
}
