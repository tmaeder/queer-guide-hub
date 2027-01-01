/**
 * LocationStampPanel — "a person checked these values". Shown per location in the
 * CMS. It stamps the SAVED values it lists, never unsaved form edits; the server
 * refuses when they changed in between.
 *
 * Phase 1: nothing is locked yet. Writes that would change a stamped value are
 * recorded (Diagnostics > Engines > Stamped locations).
 */
import { useId, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import {
  STAMP_GROUPS,
  useLocationStamp,
  type StampGroup,
  type StampMethod,
} from '@/hooks/useLocationStamp';
import {
  STAMP_GROUP_LABEL,
  STAMP_METHOD_LABEL,
  stampFieldLabel,
  stampValueText,
} from '@/lib/cms/locationStampLabels';

/** Enter in these inputs must not submit the CMS form around the panel. */
const keepEnter = (event: KeyboardEvent) => {
  if (event.key === 'Enter') event.preventDefault();
};
const METHODS = Object.keys(STAMP_METHOD_LABEL) as StampMethod[];

export function LocationStampPanel({
  venueId,
  version,
  disabled,
}: {
  venueId: string;
  version?: unknown;
  disabled?: boolean;
}) {
  const id = useId();
  const { data, isLoading, isError, save, remove } = useLocationStamp(venueId, version);
  const [selected, setSelected] = useState<StampGroup[]>([...STAMP_GROUPS]);
  const [method, setMethod] = useState<StampMethod | ''>('');
  const [note, setNote] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const act = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      setMessage({ error: false, text: done });
      return true;
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : 'Could not save.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!data || !method) return;
    const ok = await act(
      () => save({ groups: selected, fingerprint: data.fingerprint, method, note, sourceUrl }),
      'Basic data marked as checked.',
    );
    if (ok) {
      setNote('');
      setSourceUrl('');
    }
  };

  const valueOf = (field: string, value: unknown) => {
    if (field === 'city_id' && value) return data?.city ?? 'Linked';
    if (field === 'country_id' && value) return data?.country ?? 'Linked';
    return stampValueText(value);
  };

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4 rounded-element bg-muted p-4">
      <div>
        <h3 id={`${id}-title`} className="text-sm font-semibold">
          Basic data check
        </h3>
        <p className="text-13 text-muted-foreground">
          Tick what you checked, then confirm the saved values below. Save your edits first. Nothing
          is locked yet: changes to checked values are recorded.
        </p>
      </div>
      {isLoading && <AdminTextSkeleton lines={3} />}
      {isError && (
        <p role="alert" className="text-13 text-destructive">
          Could not load the check. Reload to try again.
        </p>
      )}
      {data?.merged && (
        <p className="text-13">
          This location was merged into another one. Check that one instead.
        </p>
      )}
      {data && !data.merged && (
        <>
          <ul className="space-y-4">
            {STAMP_GROUPS.map((group) => {
              const { current, stamp, changed } = data.groups[group];
              const label = STAMP_GROUP_LABEL[group];
              return (
                <li key={group} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Checkbox
                      id={`${id}-${group}`}
                      checked={selected.includes(group)}
                      disabled={disabled || busy}
                      onCheckedChange={(on) =>
                        setSelected((prior) =>
                          STAMP_GROUPS.filter((g) =>
                            g === group ? on === true : prior.includes(g),
                          ),
                        )
                      }
                    />
                    <Label htmlFor={`${id}-${group}`}>{label}</Label>
                    <span className="text-13 text-muted-foreground">
                      {stamp
                        ? [
                            `Checked ${new Date(stamp.verified_at).toLocaleDateString()}`,
                            stamp.verified_by && `by ${stamp.verified_by}`,
                            `(${STAMP_METHOD_LABEL[stamp.method]})`,
                          ]
                            .filter(Boolean)
                            .join(' ')
                        : 'Not checked yet'}
                    </span>
                    {stamp && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled || busy}
                        aria-label={`Remove check: ${label}`}
                        onClick={() => void act(() => remove(group), `${label}: check removed.`)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                  <dl className="grid gap-x-4 gap-y-1 text-13 sm:grid-cols-2">
                    {Object.entries(current).map(([field, value]) => (
                      <div key={field} className="flex min-w-0 gap-2">
                        <dt className="shrink-0 text-muted-foreground">{stampFieldLabel(field)}</dt>
                        <dd className="min-w-0 break-words">
                          {valueOf(field, value)}
                          {changed.includes(field) && <strong> · changed since the check</strong>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {stamp?.note && <p className="text-13">{stamp.note}</p>}
                </li>
              );
            })}
          </ul>
          <fieldset disabled={disabled || busy} className="space-y-2">
            <legend className="mb-2 text-13 font-medium">How did you check?</legend>
            <div className="flex flex-wrap gap-4">
              {METHODS.map((value) => (
                <label key={value} className="inline-flex min-h-10 items-center gap-2 text-13">
                  <input
                    type="radio"
                    name={`${id}-method`}
                    value={value}
                    checked={method === value}
                    onChange={() => setMethod(value)}
                    className="accent-current"
                  />
                  {STAMP_METHOD_LABEL[value]}
                </label>
              ))}
            </div>
            <Label htmlFor={`${id}-url`}>Source link (optional)</Label>
            <Input
              id={`${id}-url`}
              type="url"
              placeholder="https://"
              maxLength={500}
              onKeyDown={keepEnter}
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
            {!data.gated && (
              <>
                <Label htmlFor={`${id}-note`}>Note (optional)</Label>
                <Input
                  id={`${id}-note`}
                  maxLength={500}
                  onKeyDown={keepEnter}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </>
            )}
          </fieldset>
          <Button
            type="button"
            disabled={disabled || busy || !method || selected.length === 0}
            onClick={() => void submit()}
          >
            Basic data checked
          </Button>
        </>
      )}
      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={message.error ? 'text-13 text-destructive' : 'text-13'}
        >
          {message.text}
        </p>
      )}
    </section>
  );
}
