import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, Waves } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { toast } from '@/hooks/use-toast';
import { AdminCardSkeleton } from '@/components/admin/primitives/AdminLoading';
import {
  CityCountryAutocomplete,
  type GeoSelection,
} from '@/components/trips/create/CityCountryAutocomplete';
import {
  newPortKey,
  useCruiseAdmin,
  useDeleteCruise,
  useOrganizationSearch,
  useSaveCruise,
  validateCruiseDraft,
  type CruiseAdminData,
  type CruisePortDraft,
  type CruiseSailingDraft,
} from '@/hooks/useCruiseAdmin';
import { CRUISE_CROWDS, CRUISE_REGIONS, CRUISE_SAILING_TYPES, isStatusStale } from '@/lib/cruise';

const label = (slug: string) => slug.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const BOOKING = ['on_sale', 'limited', 'sold_out', 'waitlist'] as const;
const INCLUDES = ['taxes', 'port_fees', 'gratuities', 'drinks', 'wifi'] as const;
const PORT_STATUS = ['scheduled', 'cancelled', 'substituted'] as const;

const geo = (
  id: string | null,
  name: string | null,
  country: string | null,
): GeoSelection | null =>
  id && name
    ? {
        cityId: id,
        cityName: name,
        countryId: '',
        countryName: country ?? '',
        countryCode: null,
        timezone: null,
      }
    : null;

function Field({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{title}</Label>
      {children}
    </div>
  );
}

function Pick({
  id,
  value,
  options,
  onChange,
  placeholder,
}: {
  id: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={placeholder ?? 'Choose'} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {label(o)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function OperatorField({
  draft,
  onChange,
}: {
  draft: CruiseSailingDraft;
  onChange: (patch: Partial<CruiseSailingDraft>) => void;
}) {
  const [term, setTerm] = useState('');
  const { data: hits = [] } = useOrganizationSearch(term);
  if (draft.organization_id) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-15">{draft.organization_name ?? draft.organization_id}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onChange({ organization_id: null, organization_name: null })}
        >
          Change
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Input
        id="cruise-operator"
        value={term}
        placeholder="Search organisations"
        onChange={(e) => setTerm(e.target.value)}
      />
      {hits.length > 0 && (
        <ul className="rounded-element border border-border-hairline">
          {hits.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="w-full px-4 py-2 text-left text-sm hover:bg-muted"
                onClick={() => {
                  onChange({ organization_id: o.id, organization_name: o.name });
                  setTerm('');
                }}
              >
                {o.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const blankPort = (sea: boolean, day: number): CruisePortDraft => ({
  key: newPortKey(),
  day_number: String(day),
  port_date: '',
  is_sea_day: sea,
  city_id: null,
  city_name: null,
  country_name: null,
  arrive_time: '',
  depart_time: '',
  is_overnight: false,
  status: 'scheduled',
  note: '',
});

/**
 * CMS panel for a cruise event: the cruise_sailings row and its ordered
 * cruise_ports. Saves both in one transaction (admin_save_cruise), so a
 * failed save never leaves a sailing without its itinerary.
 *
 * The editor is keyed on the loaded data, so a refetch after save resets the
 * draft without syncing state in an effect.
 */
export function CruiseSailingPanel({ eventId, now = new Date() }: { eventId: string; now?: Date }) {
  const { data, isLoading, error, dataUpdatedAt } = useCruiseAdmin(eventId);
  if (isLoading) return <AdminCardSkeleton />;
  if (error)
    return <p className="text-sm text-destructive">Could not load cruise data: {error.message}</p>;
  if (!data) return null;
  if (data.eventType !== 'cruise') {
    return (
      <p className="text-sm text-muted-foreground">
        Cruise details apply to events of type Cruise. Change the event type and save first.
      </p>
    );
  }
  return <CruiseSailingEditor key={dataUpdatedAt} eventId={eventId} initial={data} now={now} />;
}

function CruiseSailingEditor({
  eventId,
  initial,
  now,
}: {
  eventId: string;
  initial: CruiseAdminData;
  now: Date;
}) {
  const save = useSaveCruise(eventId);
  const remove = useDeleteCruise(eventId);
  const [sailing, setSailing] = useState<CruiseSailingDraft>(initial.sailing);
  const [ports, setPorts] = useState<CruisePortDraft[]>(initial.ports);
  const [problems, setProblems] = useState<string[]>([]);
  const data = initial;

  const patch = (p: Partial<CruiseSailingDraft>) => setSailing((s) => ({ ...s, ...p }));
  const patchPort = (key: string, p: Partial<CruisePortDraft>) =>
    setPorts((list) => list.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setPorts((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const nextDay = () => {
    const last = Number(ports[ports.length - 1]?.day_number);
    return Number.isFinite(last) && last > 0 ? last + 1 : ports.length + 1;
  };

  const onSave = () => {
    const errs = validateCruiseDraft(sailing, ports);
    setProblems(errs);
    if (errs.length > 0) return;
    save.mutate(
      { sailing, ports },
      {
        onSuccess: () =>
          toast({ title: 'Cruise saved', description: `${ports.length} itinerary rows.` }),
        onError: (e) =>
          toast({ title: 'Cruise not saved', description: e.message, variant: 'destructive' }),
      },
    );
  };

  const stale = sailing.status_checked_at && isStatusStale(sailing.status_checked_at, now);

  return (
    <div className="flex flex-col gap-6" data-testid="cruise-sailing-panel">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field id="cruise-operator" title="Organiser (operator)">
          <OperatorField draft={sailing} onChange={patch} />
        </Field>
        <Field id="cruise-ship" title="Ship">
          <Input
            id="cruise-ship"
            value={sailing.ship_name}
            onChange={(e) => patch({ ship_name: e.target.value })}
          />
        </Field>
        <Field id="cruise-line" title="Cruise line">
          <Input
            id="cruise-line"
            value={sailing.cruise_line}
            onChange={(e) => patch({ cruise_line: e.target.value })}
          />
        </Field>
        <Field id="cruise-nights" title="Nights">
          <Input
            id="cruise-nights"
            inputMode="numeric"
            value={sailing.nights}
            onChange={(e) => patch({ nights: e.target.value })}
          />
        </Field>
        <Field id="cruise-type" title="Sailing type">
          <Pick
            id="cruise-type"
            value={sailing.sailing_type}
            options={CRUISE_SAILING_TYPES}
            onChange={(v) => patch({ sailing_type: v as CruiseSailingDraft['sailing_type'] })}
          />
        </Field>
        <Field id="cruise-crowd" title="Crowd">
          <Pick
            id="cruise-crowd"
            value={sailing.crowd}
            options={CRUISE_CROWDS}
            onChange={(v) => patch({ crowd: v as CruiseSailingDraft['crowd'] })}
          />
        </Field>
        <Field id="cruise-region" title="Region">
          <Pick
            id="cruise-region"
            value={sailing.region}
            options={CRUISE_REGIONS}
            onChange={(v) => patch({ region: v as CruiseSailingDraft['region'] })}
          />
        </Field>
        <CityCountryAutocomplete
          id="cruise-return"
          label="Ends in (leave empty for a round trip)"
          value={geo(sailing.return_city_id, sailing.return_city_name, null)}
          onChange={(g) =>
            patch({ return_city_id: g?.cityId ?? null, return_city_name: g?.cityName ?? null })
          }
        />
        <Field id="cruise-booking" title="Booking status">
          <Pick
            id="cruise-booking"
            value={sailing.booking_status}
            options={BOOKING}
            onChange={(v) => patch({ booking_status: v as CruiseSailingDraft['booking_status'] })}
          />
        </Field>
        <Field id="cruise-checked" title="Status checked on">
          <div className="flex items-center gap-2">
            <Input
              id="cruise-checked"
              type="date"
              value={sailing.status_checked_at}
              onChange={(e) => patch({ status_checked_at: e.target.value })}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => patch({ status_checked_at: now.toISOString().slice(0, 10) })}
            >
              Today
            </Button>
          </div>
          {stale && (
            <span className="text-13 font-semibold">
              Older than 30 days. Check the status with the operator.
            </span>
          )}
        </Field>
      </div>

      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-1 text-sm font-medium">Price includes</legend>
        {INCLUDES.map((inc) => (
          <label key={inc} className="inline-flex items-center gap-2 text-sm">
            <Checkbox
              checked={sailing.price_includes.includes(inc)}
              onCheckedChange={(v) =>
                patch({
                  price_includes: v
                    ? [...sailing.price_includes, inc]
                    : sailing.price_includes.filter((x) => x !== inc),
                })
              }
            />
            {label(inc)}
          </label>
        ))}
      </fieldset>

      <section className="flex flex-col gap-2" aria-labelledby="cruise-itinerary-admin">
        <h4 id="cruise-itinerary-admin" className="text-15 font-bold">
          Itinerary
        </h4>
        <p className="text-13 text-muted-foreground">
          One row per port call or sea day, in sailing order. Start with the departure port. Mark a
          port as cancelled instead of deleting it when a ship skips it.
        </p>
        <ol className="flex flex-col gap-2">
          {ports.map((p, i) => (
            <li
              key={p.key}
              className="flex flex-col gap-2 rounded-element border border-border-hairline p-4"
              data-testid="cruise-port-row"
            >
              <div className="flex flex-wrap items-end gap-2">
                <Field id={`day-${p.key}`} title="Day">
                  <Input
                    id={`day-${p.key}`}
                    className="w-20"
                    inputMode="numeric"
                    value={p.day_number}
                    onChange={(e) => patchPort(p.key, { day_number: e.target.value })}
                  />
                </Field>
                <Field id={`date-${p.key}`} title="Date">
                  <Input
                    id={`date-${p.key}`}
                    type="date"
                    value={p.port_date}
                    onChange={(e) => patchPort(p.key, { port_date: e.target.value })}
                  />
                </Field>
                <div className="inline-flex min-h-10 items-center gap-2 text-sm">
                  <Checkbox
                    id={`is_sea_day-${p.key}`}
                    checked={p.is_sea_day}
                    onCheckedChange={(v) => patchPort(p.key, { is_sea_day: !!v })}
                  />
                  <Label htmlFor={`is_sea_day-${p.key}`}>Sea day</Label>
                </div>
                <div className="ml-auto flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Move row ${i + 1} up`}
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Move row ${i + 1} down`}
                    onClick={() => move(i, 1)}
                    disabled={i === ports.length - 1}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove row ${i + 1}`}
                    onClick={() => setPorts((list) => list.filter((x) => x.key !== p.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {!p.is_sea_day && (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                  <div className="md:col-span-2">
                    <CityCountryAutocomplete
                      id={`city-${p.key}`}
                      label="Port city"
                      value={geo(p.city_id, p.city_name, p.country_name)}
                      onChange={(g) =>
                        patchPort(p.key, {
                          city_id: g?.cityId ?? null,
                          city_name: g?.cityName ?? null,
                          country_name: g?.countryName ?? null,
                        })
                      }
                    />
                  </div>
                  <Field id={`arr-${p.key}`} title="Arrives">
                    <Input
                      id={`arr-${p.key}`}
                      type="time"
                      value={p.arrive_time}
                      onChange={(e) => patchPort(p.key, { arrive_time: e.target.value })}
                    />
                  </Field>
                  <Field id={`dep-${p.key}`} title="Departs">
                    <Input
                      id={`dep-${p.key}`}
                      type="time"
                      value={p.depart_time}
                      onChange={(e) => patchPort(p.key, { depart_time: e.target.value })}
                    />
                  </Field>
                  <div className="inline-flex items-center gap-2 text-sm">
                    <Checkbox
                      id={`is_overnight-${p.key}`}
                      checked={p.is_overnight}
                      onCheckedChange={(v) => patchPort(p.key, { is_overnight: !!v })}
                    />
                    <Label htmlFor={`is_overnight-${p.key}`}>Overnight</Label>
                  </div>
                  <Field id={`status-${p.key}`} title="Status">
                    <Pick
                      id={`status-${p.key}`}
                      value={p.status}
                      options={PORT_STATUS}
                      onChange={(v) => patchPort(p.key, { status: v as CruisePortDraft['status'] })}
                    />
                  </Field>
                  <div className="md:col-span-2">
                    <Field id={`note-${p.key}`} title="Note (shown to readers)">
                      <Input
                        id={`note-${p.key}`}
                        maxLength={500}
                        value={p.note}
                        onChange={(e) => patchPort(p.key, { note: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setPorts((l) => [...l, blankPort(false, nextDay())])}
          >
            <Plus className="h-4 w-4" aria-hidden /> Add port
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setPorts((l) => [...l, blankPort(true, nextDay())])}
          >
            <Waves className="h-4 w-4" aria-hidden /> Add sea day
          </Button>
        </div>
      </section>

      {problems.length > 0 && (
        <ul className="list-disc pl-6 text-sm text-destructive" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={onSave} loading={save.isPending}>
          Save cruise details
        </Button>
        {data?.exists && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline">
                Remove cruise details
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove cruise details?</AlertDialogTitle>
                <AlertDialogDescription>
                  This deletes the ship, operator and itinerary for this event. The event itself
                  stays. It cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() =>
                    remove.mutate(undefined, {
                      onSuccess: () => toast({ title: 'Cruise details removed' }),
                      onError: (e) =>
                        toast({
                          title: 'Not removed',
                          description: e.message,
                          variant: 'destructive',
                        }),
                    })
                  }
                >
                  Remove
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </div>
  );
}
