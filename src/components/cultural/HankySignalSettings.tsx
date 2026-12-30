import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { HANKY_CODE } from '@/lib/flags';
import { useToast } from '@/hooks/use-toast';
import {
  useHankyVariants,
  useMyHankySignals,
  useRevokeHankySignal,
  useSetHankySignal,
} from '@/hooks/useCulturalGraph';
import type { HankySide } from '@/types/cultural';
import { HankySignalChip } from './HankySignal';

export function HankySignalSettings() {
  const { data: variants = [] } = useHankyVariants();
  const { data: signals = [], isLoading } = useMyHankySignals();
  const setSignal = useSetHankySignal();
  const revokeSignal = useRevokeHankySignal();
  const { toast } = useToast();
  const [variantId, setVariantId] = useState('');
  const [side, setSide] = useState<HankySide>('left');
  const [confirmed, setConfirmed] = useState(false);
  const selectedVariant = variants.find((variant) => variant.id === variantId);
  const selectedRegistryId = selectedVariant?.render_spec.registryId;
  const selectedEntry = HANKY_CODE.find((entry) => entry.id === selectedRegistryId);
  const entries = useMemo(
    () =>
      signals.flatMap((signal) => {
        const registryId = signal.cultural_variants?.render_spec.registryId;
        const entry = HANKY_CODE.find((candidate) => candidate.id === registryId);
        return entry ? [{ signal, entry }] : [];
      }),
    [signals],
  );

  const save = async () => {
    if (!variantId || !confirmed) return;
    try {
      await setSignal.mutateAsync({ variantId, side, visibility: 'public_adult' });
      setVariantId('');
      setConfirmed(false);
      toast({
        title: 'Hanky signal saved',
        description: 'Visible after a viewer affirms they are 18+.',
      });
    } catch (error) {
      toast({
        title: 'Could not save signal',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  return (
    <section aria-labelledby="hanky-settings-heading" className="space-y-4">
      <div>
        <h3 id="hanky-settings-heading" className="text-title font-bold">
          Hanky signals
        </h3>
        <p className="mt-1 text-13 leading-relaxed text-muted-foreground">
          Optional 18+ scene signals. Your color and side are public to visitors who affirm they are
          adults. Compact profile cards show no explicit meaning.
        </p>
      </div>

      {!isLoading && entries.length > 0 && (
        <ul className="flex list-none flex-wrap gap-2 p-0">
          {entries.map(({ signal, entry }) => (
            <li key={signal.id} className="flex items-center gap-2">
              <HankySignalChip entry={entry} side={signal.side} />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={revokeSignal.isPending && revokeSignal.variables === signal.id}
                onClick={() => revokeSignal.mutate(signal.id)}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 rounded-container bg-muted p-4 md:grid-cols-2">
        <label className="text-13 font-bold">
          Color
          <select
            value={variantId}
            onChange={(event) => setVariantId(event.target.value)}
            className="mt-2 h-10 w-full rounded-element border border-input bg-background px-4 font-normal"
          >
            <option value="">Choose a color</option>
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.label}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend className="text-13 font-bold">Side</legend>
          <div className="mt-2 flex gap-2">
            {(['left', 'right', 'both'] as const).map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={side === value ? 'default' : 'outline'}
                aria-pressed={side === value}
                onClick={() => setSide(value)}
              >
                {value === 'both'
                  ? 'Both'
                  : value === 'left'
                    ? 'Left / giving'
                    : 'Right / receiving'}
              </Button>
            ))}
          </div>
        </fieldset>
        {selectedEntry && (
          <div className="md:col-span-2">
            <HankySignalChip entry={selectedEntry} side={side} />
          </div>
        )}
        <div className="flex items-start gap-4 text-13 leading-relaxed md:col-span-2">
          <Checkbox
            id="hanky-public-consent"
            checked={confirmed}
            onCheckedChange={(value) => setConfirmed(value === true)}
          />
          <label htmlFor="hanky-public-consent">
            I understand this can disclose a sexual interest or role. I choose to show it publicly
            to age-affirmed visitors and can revoke it at any time.
          </label>
        </div>
        <div className="md:col-span-2">
          <Button
            type="button"
            disabled={!variantId || !confirmed}
            loading={setSignal.isPending}
            onClick={save}
          >
            Add public signal
          </Button>
        </div>
      </div>
    </section>
  );
}
