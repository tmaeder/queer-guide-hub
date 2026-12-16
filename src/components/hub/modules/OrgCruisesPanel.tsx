import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CruiseSubmissionSteps } from '@/components/submission/CruiseSubmissionSteps';
import { useAuth } from '@/hooks/useAuth';
import { useCruiseSailing } from '@/hooks/useCruises';
import {
  useManagedCruises,
  useRequestCruiseChange,
  useUpdateManagedCruise,
} from '@/hooks/useManagedCruises';
import {
  CRUISE_BOOKING_STATUSES,
  CRUISE_PRICE_INCLUDES,
  draftFromManagedCruise,
  type ManagedCruise,
  type SailingForDraft,
} from '@/lib/cruiseSubmission';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'AUD', 'CAD'] as const;
const day = (v: string | null) => (v ? v.slice(0, 10) : '');

/**
 * "Our cruises" for a verified organisation owner in /hub/listings. Status,
 * price, inclusions, booking link and description save live
 * (update_managed_cruise); title, dates, ship and route go to review as a
 * change request (request_cruise_change).
 */
export function OrgCruisesPanel({ organizationId }: { organizationId: string }) {
  const { t } = useTranslation();
  const query = useManagedCruises();
  const cruises = (query.data ?? []).filter((c) => c.organization_id === organizationId);

  if (query.isPending) return <p role="status">{t('ownership.cruises.loading')}</p>;
  if (query.error)
    return (
      <div role="alert">
        {query.error.message}{' '}
        <Button variant="outline" onClick={() => query.refetch()}>
          {t('ownership.reload', 'Reload')}
        </Button>
      </div>
    );

  return (
    <section className="grid gap-4" aria-labelledby={`org-cruises-${organizationId}`}>
      <h4 id={`org-cruises-${organizationId}`} className="text-15 font-bold">
        {t('ownership.cruises.title')}
      </h4>
      <p className="text-13 text-muted-foreground">{t('ownership.cruises.intro')}</p>
      {cruises.length === 0 ? (
        <p>{t('ownership.cruises.empty')}</p>
      ) : (
        <ul className="grid gap-4">
          {cruises.map((c) => (
            <ManagedCruiseRow key={`${c.event_id}:${c.updated_at}`} cruise={c} />
          ))}
        </ul>
      )}
      <LocalizedLink className="underline" to="/submit/event?event_type=cruise">
        {t('ownership.cruises.addNew')}
      </LocalizedLink>
    </section>
  );
}

function ManagedCruiseRow({ cruise }: { cruise: ManagedCruise }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'view' | 'edit' | 'change' | 'requested'>('view');
  return (
    <li className="grid gap-2 rounded-element border border-border-hairline p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">
          {cruise.slug ? (
            <LocalizedLink to={`/events/${cruise.slug}`} className="underline">
              {cruise.title}
            </LocalizedLink>
          ) : (
            cruise.title
          )}
        </span>
        <span className="text-13 text-muted-foreground">
          {day(cruise.start_date)} – {day(cruise.end_date)}
          {cruise.ship_name ? ` · ${cruise.ship_name}` : ''}
        </span>
      </div>
      <p className="text-13">
        {t(`events.cruise.status.${cruise.booking_status}`)}
        {cruise.status_checked_at
          ? ` · ${t('ownership.cruises.checked', { date: day(cruise.status_checked_at) })}`
          : ''}
      </p>
      {(cruise.change_pending || mode === 'requested') && (
        <p role="status" className="text-13 font-semibold">
          {t('ownership.cruises.changePending')}
        </p>
      )}
      {mode === 'view' && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setMode('edit')}>
            {t('ownership.cruises.update')}
          </Button>
          {!cruise.change_pending && (
            <Button variant="ghost" size="sm" onClick={() => setMode('change')}>
              {t('ownership.cruises.requestChange')}
            </Button>
          )}
        </div>
      )}
      {mode === 'edit' && <LiveEditForm cruise={cruise} onClose={() => setMode('view')} />}
      {mode === 'change' && (
        <ChangeRequest
          cruise={cruise}
          onCancel={() => setMode('view')}
          onDone={() => setMode('requested')}
        />
      )}
    </li>
  );
}

function LiveEditForm({ cruise, onClose }: { cruise: ManagedCruise; onClose: () => void }) {
  const { t } = useTranslation();
  const update = useUpdateManagedCruise();
  const [status, setStatus] = useState<string>(cruise.booking_status);
  const [price, setPrice] = useState(cruise.price_min == null ? '' : String(cruise.price_min));
  const [currency, setCurrency] = useState(cruise.currency ?? 'USD');
  const [includes, setIncludes] = useState<string[]>(cruise.price_includes ?? []);
  const [link, setLink] = useState(cruise.ticket_url ?? '');
  const [description, setDescription] = useState(cruise.description ?? '');
  const id = cruise.event_id;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate(
          {
            eventId: id,
            expectedUpdatedAt: cruise.updated_at,
            changes: {
              booking_status: status,
              price_min: price.trim().replace(',', '.'),
              currency: price.trim() ? currency : '',
              price_includes: includes,
              ticket_url: link.trim(),
              description,
            },
          },
          { onSuccess: onClose },
        );
      }}
    >
      <p className="text-13 text-muted-foreground">{t('ownership.cruises.liveNote')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor={`mc-status-${id}`}>{t('contributeForm.cruise.bookingStatus')}</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id={`mc-status-${id}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CRUISE_BOOKING_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {t(`events.cruise.status.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`mc-link-${id}`}>{t('contributeForm.cruise.ticketUrl')}</Label>
          <Input
            id={`mc-link-${id}`}
            type="url"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`mc-price-${id}`}>{t('contributeForm.cruise.priceFrom')}</Label>
          <Input
            id={`mc-price-${id}`}
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`mc-currency-${id}`}>{t('contributeForm.cruise.currency')}</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger id={`mc-currency-${id}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-1 text-sm font-medium">
          {t('contributeForm.cruise.priceIncludes')}
        </legend>
        {CRUISE_PRICE_INCLUDES.map((inc) => (
          <label key={inc} className="inline-flex items-center gap-2 text-sm">
            <Checkbox
              checked={includes.includes(inc)}
              onCheckedChange={(v) =>
                setIncludes(v ? [...includes, inc] : includes.filter((x) => x !== inc))
              }
            />
            {t(`contributeForm.cruise.includes.${inc}`)}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-1">
        <Label htmlFor={`mc-desc-${id}`}>{t('ownership.cruises.description')}</Label>
        <Textarea
          id={`mc-desc-${id}`}
          maxLength={20000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      {update.error && (
        <p role="alert" className="text-destructive">
          {update.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={update.isPending}>
          {t('ownership.cruises.save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('common.cancel', 'Cancel')}
        </Button>
      </div>
    </form>
  );
}

function ChangeRequest({
  cruise,
  onCancel,
  onDone,
}: {
  cruise: ManagedCruise;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const sailing = useCruiseSailing(cruise.event_id, true);
  const request = useRequestCruiseChange();
  const [title, setTitle] = useState(cruise.title);

  if (sailing.isPending) return <p role="status">{t('ownership.cruises.loading')}</p>;
  if (!user) return null;

  return (
    <div className="grid gap-4">
      <p className="text-13 text-muted-foreground">{t('ownership.cruises.changeNote')}</p>
      <div className="grid gap-1">
        <Label htmlFor={`cr-title-${cruise.event_id}`}>{t('ownership.cruises.cruiseTitle')}</Label>
        <Input
          id={`cr-title-${cruise.event_id}`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <CruiseSubmissionSteps
        basics={{ title, description: cruise.description ?? '' }}
        userId={user.id}
        initialDraft={draftFromManagedCruise(
          cruise,
          (sailing.data ?? null) as SailingForDraft | null,
          user.email ?? '',
        )}
        lockOrganizer
        onSubmitDraft={async (draft) => {
          if (!title.trim()) throw new Error(t('ownership.cruises.titleRequired'));
          await request.mutateAsync({
            eventId: cruise.event_id,
            basics: { title, description: cruise.description ?? '' },
            draft,
          });
        }}
        onBackToBasics={onCancel}
        onSubmitted={onDone}
      />
    </div>
  );
}
